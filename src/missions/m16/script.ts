import m16Dialogue from '../../data/dialogue/M16.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import type { CutsceneDef } from '../../narrative/cutscene';
import { setCutsceneEdit } from '../../narrative/cutsceneData';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { BAIT_SPOTS, baitBoxAt } from '../../world/regions/back_alley/layout';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { ALLEY_ID, BAIT_NEAR, BEAT_OF, COOLDOWN, DEN_ARRIVE_YAW, DEN_ID, DRAIN, EV, FLOOD_CUTSCENE, GAS_NEAR, HOME, KEEP, LAMP_NEAR, LINE_GAP, lineTogether, M16, PEST_SPAWNS, PEST_SPAWNS_AT_VAN, PUP_IDS, PUPS, SPRAYER_ID } from './data';

/**
 * Dialogue the script composes from M16.json: the home talk at Haru's nest before the den scene (P3-032 moved Tetsu's flood
 * story and Obaa Miso's onigiri into the cutscene `M16_flood`). All four home: Ginko's "All four", Kobu's "Are they safe?",
 * Haru's "All safe" and Ginko's "Otsukare". A pup lost to the van: no "All four" and no "All safe" (decisions.md 2026-10-20
 * P3-003). The talk objective `m16_end` plays it.
 */
export const FINALE_ID = 'M16_end_final';

export function composeFinale(file: unknown, allSafe: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const lines = (id: string): DialogueDef['lines'] => defs.get(id)?.lines ?? [];
  const end = lines('M16_end').filter((l) => allSafe || l.id !== 'M16_210');
  return { id: FINALE_ID, lines: [...(allSafe ? lines('M16_safe') : []), ...end] };
}

/** The flood scene's count (Tetsu's "One, two, three, four", Haru's "Four. All home") and its lost pup line (M16_410). */
export const FLOOD_COUNT = ['M16_390', 'M16_400'] as const;
export const FLOOD_LOST_LINE = 'M16_410';

/**
 * P3-032 (P3-003's rule): the flood scene for a run that lost a pup to the van. The shot with the count drops it and ends
 * on Tetsu's "One bed is empty"; a lost pup is not in the scene (the cast's `pup1..4` are the line's pups by id and look).
 * Pure: the def the cutscene edit returns.
 */
export function floodForRun(def: CutsceneDef, lost: readonly string[]): CutsceneDef {
  if (lost.length === 0) return def;
  const keep = (who: string): boolean => !lost.includes(who.toLowerCase());
  return {
    ...def,
    shots: def.shots.map((s) => {
      const lines = s.lines?.some((id) => (FLOOD_COUNT as readonly string[]).includes(id)) ? [...s.lines.filter((id) => !(FLOOD_COUNT as readonly string[]).includes(id)), FLOOD_LOST_LINE] : s.lines;
      const actors = s.actors?.filter((a) => keep(a.who));
      return { ...s, ...(lines ? { lines } : {}), ...(actors ? { actors } : {}) };
    }),
  };
}

const IN_ALLEY = [M16.alley, M16.gather, M16.drain] as const;
const WITH_PUPS = [M16.gather, M16.drain] as const;
const ALL = [...IN_ALLEY, M16.den, M16.home] as const;
const ENDING = [M16.end, M16.flood] as const;

/**
 * P2-116: the objectives during which each M16.json dialogue may start. The open brief and the bait warning come on the way
 * up the alley; the pup lines from the gathering on; the drain line as Haru reaches it with the pups (beat 4); the finale on
 * the end talk. Reactions (gas, the van, the lamp, seen, a pup taken) on any alley beat.
 */
export const M16_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M16_open: [M16.alley],
  M16_bait: [...IN_ALLEY],
  M16_gas: [...IN_ALLEY],
  M16_gas_hit: [...IN_ALLEY],
  M16_pups: [M16.gather],
  M16_pup1: [...WITH_PUPS],
  M16_pup2: [...WITH_PUPS],
  M16_pup3: [...WITH_PUPS],
  M16_pup4: [...WITH_PUPS, M16.den],
  M16_lamp: [...WITH_PUPS],
  M16_van: [...IN_ALLEY],
  M16_left: [...WITH_PUPS, M16.home],
  M16_drain: [M16.den],
  M16_safe: [M16.end],
  M16_end: [M16.end],
  [FINALE_ID]: [M16.end],
  M16_caught: [...IN_ALLEY],
  M16_retry: [...ALL],
  M16_idle: [...WITH_PUPS],
  M16_pup_lost: [...WITH_PUPS],
  // P3-032: played by the flood cutscene (its shots name the lines), never by the script's queue.
  M16_onigiri: [...ENDING],
  M16_flood: [...ENDING],
  M16_flood_lost: [...ENDING],
};

/**
 * P2-116: M16's instruction lines: Ginko's "Bring them to the den", "Hold your breath and cross when it thins", "Squeak and
 * they follow. Stop and they wait", the lamp's "Get the pups behind cover", the van's "Down, all of you", the idle nudge,
 * "Keep moving" after a pup is taken.
 */
export const M16_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M16_020: [M16.alley, M16.gather],
  M16_060: [...IN_ALLEY],
  M16_100: [...WITH_PUPS],
  M16_150: [...WITH_PUPS],
  M16_160: [...IN_ALLEY],
  M16_250: [...WITH_PUPS],
  M16_270: [...WITH_PUPS],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M16_070', 'M16_080', 'M16_110', 'M16_120', 'M16_130', 'M16_140', 'M16_150', 'M16_160', 'M16_170', 'M16_230', 'M16_260', 'M16_270']);
/** Seconds of an objective without progress before Ginko's nudge. */
const IDLE_NUDGE = 35;
/** The exterminators' mutters while Haru is in the alley (seconds into the run), and the cold pup's while the line waits. */
const PEST_MUTTERS = [
  { at: 25, id: 'M16_b01' },
  { at: 50, id: 'M16_b02' },
] as const;
const COLD_PUP = { after: 30, id: 'M16_b04' } as const;

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * M16 director. Alley (dusk): the two Kujo exterminators on their lanes (the baiter north, the sprayer south with his chest
 * torch), the four pups in their nests (`spawnPups`; a squeak gathers them, sneaking or standing still sits them, gas runs a
 * pup home, a grab loses it to the van), the van's headlight passes (`world:sweep`). Every pup taken fails the run
 * (`pups_all_lost`, the def's `onEvent`). Den: the pups that came down the drain, spawned in the line behind Haru, and the
 * walk home to Haru's nest (`m16_home`), the composed finale. Events for the lines: the bait boxes, the gas clouds and the
 * coughs, each pup found, the sprayer near while the pups are out, the van, a pup left behind, a pup taken, all safe.
 */
export function createM16Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m16Dialogue);
  const triggers = triggersOf(m16Dialogue);
  const barkIds = new Set(((m16Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), FINALE_ID]);
  registerDialogue(composeFinale(m16Dialogue, true));
  const leads = leadsNow(instructionDialogues(fileDefs, M16_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M16_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M16_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M16_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M16_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M16.alley ? null : c;
    // P3-045: m16_gather's instruction (M16_020) shows in the alley beat, so "Pups, up!" may lead into M16_100.
  }, () => host.elapsed() - enteredAt, undefined, { given: (o) => given.has(o) });
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M16_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  /** Each pup's state as the group escort last reported it (`pups:state`), in the region loaded now. */
  const pupState = new Map<string, string>();
  /** Pups gathered at least once in the alley this run (Haru's "One ... Four"). */
  const found = new Set<string>();
  /** Pups lost to the van (kept over restarts in the den). */
  const lost = new Set<string>(PUP_IDS.filter((id) => host.kept?.(KEEP.lost(id)) === true));
  /** The bait boxes on the alley floor (the van's two, then each one a man lays). */
  const baits: Vec3Tuple[] = BAIT_SPOTS.filter((b) => b.laid).map((b) => baitBoxAt(b));
  const said = new Set<string>();
  let lastSeen = -Infinity;
  let lastGasHurt = -Infinity;
  let lastBehind = -Infinity;
  let lastMutter = -Infinity;
  let waitingSince: number | null = null;
  let allFailed = false;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) queue.bark(id);
      else queue.say(id, beat);
    }
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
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
    pupState.clear();
    waitingSince = null;
    ready = null;
  };

  /** The alley: the exterminators and the four pups in their nests (a restart in the alley gathers all four again). */
  const setupAlley = (): void => {
    teardown();
    ready = ALLEY_ID;
    lost.clear();
    // The guards are not removed with the rest (as M11's): a catch ends the run from inside a guard's own step; the next
    // region load clears them with the whole guard system.
    // A restart past beat 1 (cp_nests) begins their loop at the van (`atVan`): fair to a rat by the nests.
    host.spawnActors(host.done().includes(M16.alley) ? PEST_SPAWNS_AT_VAN : PEST_SPAWNS);
    // P4-062: a restart at cp_line (the gather done, the drain not yet): all four pups in the line behind Haru, as they were.
    const feet = host.feet();
    if (feet && host.done().includes(M16.gather) && !host.done().includes(M16.drain)) {
      if (!host.spawnPups) return;
      // Haru stands facing the drain mouth (the checkpoint's `face`): the line is behind him, to the west.
      const mouth = host.anchor(DRAIN.at);
      const yaw = mouth ? Math.atan2(mouth[0] - feet[0], mouth[2] - feet[2]) : Math.PI / 2;
      removers.push(host.spawnPups({ follow: true, pups: lineBehind(PUPS, feet, yaw) }));
      for (const p of PUPS) {
        pupState.set(p.id, 'follow');
        found.add(p.id);
      }
      return;
    }
    if (host.spawnPups) removers.push(host.spawnPups({ pups: PUPS.map((p) => ({ id: p.id, nest: p.nest, yaw: p.yaw, look: p.look })) }));
    for (const p of PUPS) pupState.set(p.id, 'nest');
  };

  /** The pups in the line behind Haru facing `yaw`: a 2 by 2 block, the first pair 0.42 m back (the den's arrival too). */
  const lineBehind = (pups: typeof PUPS, feet: Vec3Tuple, yaw: number): Array<{ id: string; nest: Vec3Tuple; yaw: number; look: number }> => {
    const bx = -Math.sin(yaw);
    const bz = -Math.cos(yaw);
    return pups.map((p, i) => {
      const back = 0.42 + Math.floor(i / 2) * LINE_GAP;
      const side = (i % 2 === 0 ? -1 : 1) * 0.12;
      const nest: Vec3Tuple = [feet[0] + bx * back + bz * side, feet[1], feet[2] + bz * back - bx * side];
      return { id: p.id, nest, yaw, look: p.look };
    });
  };

  /**
   * The den: the pups that came down the drain, in the line behind Haru (a 2 by 2 block at the culvert's mouth). After an
   * arrival through the drain the alley's losses are kept for a restart in the den.
   */
  const setupDen = (feet: Vec3Tuple, arrived: boolean): void => {
    teardown();
    ready = DEN_ID;
    if (arrived) for (const id of lost) host.keep?.(KEEP.lost(id));
    const came = PUPS.filter((p) => !lost.has(p.id));
    if (!host.spawnPups || came.length === 0) return;
    // Haru comes out of the culvert facing north into the den (`drain_exit`): the pups are behind him, at its mouth.
    removers.push(host.spawnPups({ follow: true, pups: lineBehind(came, feet, DEN_ARRIVE_YAW) }));
    for (const p of came) pupState.set(p.id, 'follow');
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M16.alley:
        if (host.fresh) fire('start', beat);
        break;
      case M16.gather:
        fire('beat:2', beat);
        break;
      case M16.drain:
        fire('beat:3', beat);
        break;
      case M16.den:
        fire('beat:4', beat);
        break;
      case M16.end:
        // The talk objective plays the composed home talk (all four safe, or without "All safe"); the flood scene follows.
        queue.clear();
        registerDialogue(composeFinale(m16Dialogue, lost.size === 0));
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

  /** A pup taken by an exterminator: lost to the van; every pup taken fails the run. */
  const onLost = (id: string): void => {
    if (lost.has(id) || ready !== ALLEY_ID) return;
    lost.add(id);
    progressAt = host.elapsed();
    queue.clear();
    host.dialogue.stop?.();
    event(EV.lostVan, { id, lost: lost.size });
    if (lost.size >= PUP_IDS.length && !allFailed) {
      allFailed = true;
      host.bus.emit('mission:event', { type: 'pups_all_lost', data: { source: 'm16' } });
    }
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      const data = (e.data ?? {}) as { source?: string; by?: string };
      if (data.source === 'mission') return;
      if (e.type !== 'detected' || ready !== ALLEY_ID) return;
      const now = host.elapsed();
      if (now - lastSeen < COOLDOWN.seen) return;
      lastSeen = now;
      queue.clear();
      host.dialogue.stop?.();
      fire('event:detected', beatNow());
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('pups:state', (e) => {
      pupState.set(e.id, e.to);
      if (ready !== ALLEY_ID) return;
      if (e.to === 'follow' && !found.has(e.id)) {
        found.add(e.id);
        progressAt = host.elapsed();
        event(EV.pupFound(found.size), { id: e.id });
      }
    }),
    host.bus.on('escort:grabbed', (e) => {
      if (PUP_IDS.includes(e.id)) onLost(e.id);
    }),
    host.bus.on('escort:squeak', (e) => {
      if (e.reason !== 'behind' || !PUP_IDS.includes(e.id) || (cur !== M16.gather && cur !== M16.drain && cur !== M16.home)) return;
      const now = host.elapsed();
      // "Where is my little one?" fits only this moment (P3-045): never queued behind other lines (a pup just found squeaks
      // as Haru walks on, and the line played 8 s late after "Three"), and the cooldown runs from a line that plays.
      if (now - lastBehind < COOLDOWN.behind || queue.busy) return;
      lastBehind = now;
      event(EV.leftBehind, { id: e.id });
    }),
    // A man lays a box: it is on the floor now (the bait line), and his puff over it is a gas cloud.
    host.bus.on('ai:work', (e) => {
      if (e.phase === 'place' && e.kind === 'bait' && e.at) baits.push([...e.at]);
    }),
    host.bus.on('hazard:gas', (e) => {
      const feet = host.feet();
      if (e.phase === 'spawn' && feet && ready === ALLEY_ID && flat(feet, e.pos) <= GAS_NEAR) once(EV.gasCloud, { id: e.id });
    }),
    host.bus.on('player:damage', (e) => {
      if (e.source !== 'gas' || ready !== ALLEY_ID) return;
      const now = host.elapsed();
      if (now - lastGasHurt < COOLDOWN.gas) return;
      lastGasHurt = now;
      event(EV.gasHurt);
    }),
    host.bus.on('world:sweep', (e) => {
      if (e.on && ready === ALLEY_ID) once(EV.van);
    }),
    // P3-032: the flood scene brings its own sleeping pups (the cast's, in the den's east nests): the line's pups step out.
    host.bus.on('cutscene:start', (e) => {
      if (e.id !== FLOOD_CUTSCENE) return;
      queue.clear();
      for (const off of removers.splice(0)) off();
      pupState.clear();
      const home = PUP_IDS.length - lost.size;
      host.emit(home === PUP_IDS.length ? EV.flood : EV.floodLost, { home });
      host.emit(EV.onigiri);
    }),
  ];
  // P3-032: the flood scene of this run (a pup lost: no count, Tetsu's "One bed is empty", that pup's bed empty).
  setCutsceneEdit(FLOOD_CUTSCENE, (def) => floodForRun(def, [...lost]));

  /** Lines and barks read from where Haru, the men and the pups are. */
  const stepAlley = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!said.has(EV.baitNear) && baits.some((b) => flat(b, feet) <= BAIT_NEAR)) once(EV.baitNear);
    const c = host.pups?.() ?? null;
    if (!said.has(EV.lamp) && c && c.line > 0) {
      const g = host.guards().find((x) => x.id === SPRAYER_ID);
      if (g && flat(g.pos, feet) <= LAMP_NEAR) once(EV.lamp);
    }
    // The men's mutters, one at a time, while one of them is within earshot.
    for (const m of PEST_MUTTERS) {
      if (said.has(m.id) || now < m.at || now - lastMutter < 12 || queue.busy) continue;
      if (!host.guards().some((g) => flat(g.pos, feet) < 9)) continue;
      said.add(m.id);
      lastMutter = now;
      queue.bark(m.id);
      break;
    }
    // A pup's "So cold..." once the line has waited a while.
    if (c && c.waiting > 0 && c.with === 0) waitingSince ??= now;
    else waitingSince = null;
    if (waitingSince !== null && now - waitingSince >= COLD_PUP.after && !said.has(COLD_PUP.id) && !queue.busy) {
      said.add(COLD_PUP.id);
      queue.bark(COLD_PUP.id);
    }
    // Beat 2: every pup that is not lost is with Haru (in the line).
    if (cur === M16.gather && lineTogether(c, Infinity)) {
      progressAt = now;
      host.complete(M16.gather);
    }
    // Beat 3: at the drain's mouth with the line close behind.
    const mouth = host.anchor(DRAIN.at);
    if (cur === M16.drain && mouth && flat(feet, mouth) <= DRAIN.radius && lineTogether(c)) {
      progressAt = now;
      host.complete(M16.drain);
    }
    // The HUD marker: the nearest pup still in its nest while gathering (or one run home from the gas later).
    if (cur === M16.gather || cur === M16.drain) {
      let best: Vec3Tuple | null = null;
      for (const p of PUPS) {
        if (pupState.get(p.id) !== 'nest') continue;
        if (!best || flat(p.nest, feet) < flat(best, feet)) best = p.nest;
      }
      host.setMarker(best);
    }
  };

  /** The den: home when Haru stands at his nest with every pup that came close by. */
  const stepDen = (feet: Vec3Tuple): void => {
    if (cur !== M16.home) return;
    const nest = host.anchor(HOME.at);
    const c = host.pups?.() ?? null;
    const pupsOk = !c || (c.line === c.total && c.spread <= HOME.pups);
    if (nest && flat(feet, nest) <= HOME.haru && pupsOk) {
      // All four home: the optional (a raw event the def's onEvent marks; its line, Ginko's "All four", opens the finale).
      if (lost.size === 0) host.bus.emit('mission:event', { type: EV.allSafe, data: { source: 'm16' } });
      host.complete(M16.home);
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
        const from = ready;
        if (region === ALLEY_ID) setupAlley();
        else if (region === DEN_ID) setupDen(feet, from === ALLEY_ID);
        else if (ready !== null) teardown();
      }
      if (feet && ready === ALLEY_ID) stepAlley(feet);
      if (feet && ready === DEN_ID) stepDen(feet);
      queue.step();
      if (cur && (cur === M16.gather || cur === M16.drain) && now - progressAt > IDLE_NUDGE && !queue.busy && !idleFired.has(cur)) {
        idleFired.add(cur);
        fire(`idle:${IDLE_NUDGE}`, beatNow());
      }
    },
    dispose(): void {
      setCutsceneEdit(FLOOD_CUTSCENE, null);
      offGiven();
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      teardown();
    },
  };
}
