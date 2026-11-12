import m05Dialogue from '../../data/dialogue/M05.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { sampleWater, type FlowZone } from '../../systems/water';
import { ALLEY_CAT, FLOOD_ZONE } from '../../world/regions/back_alley/layout';
import { GoalEta } from '../runtime/eta';
import { AlleyGate, GATE_PULL, inAlleyGate } from '../alleyGate';
import { AlleyGateCue } from '../alleyGateCue';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { DenkiActor } from './denki';
import { ALLEY_ID, ARCADE_ID, BEAT_OF, CAT_ID, COOLDOWN, DENKI_MEET, DENKI_SPOT, DENKI_YAW, HOSE_ZONE, M05, SWEEPER_ID, SWEEPER_SPAWN, SWEPT_EVENT } from './data';
import { hideDuringOutro, outroFor } from '../outro';

/** The closing dialogue: Denki's goodbye, his snack recipe (`event:denki_recipe`), then Ginko calling from afar. */
export const FINALE_ID = 'M05_end_final';

export function composeFinale(file: unknown): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M05_end')?.lines ?? [];
  const recipe = defs.get('M05_recipe')?.lines ?? [];
  // Denki's first line, the recipe, then Ginko's call home last. P7-211: the outro runs 20 s or less: Haru's "Some?" (M05_230) and
  // Denki's "Most! Okay, a few!" (M05_240) are cut (the gadget joke is told once, in M05_220).
  return { id: FINALE_ID, lines: [...end.slice(0, 1), ...recipe, ...end.slice(-1)] };
}

const IN_ALLEY = [M05.line, M05.cat] as const;

/**
 * P2-116: the objectives during which each M05.json dialogue may start (see `M02_LINE_OBJECTIVES`). `M05_end` and `M05_recipe`
 * are played as the composed finale (`M05_end_final`); they are listed so the table covers the file.
 */
export const M05_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M05_brief: [M05.alley],
  M05_hose: [M05.alley],
  M05_water: [M05.line],
  M05_splash: IN_ALLEY,
  M05_cat: [M05.cat],
  M05_cat_stir: [M05.cat],
  M05_cat_past: [M05.cat],
  M05_denki: [M05.denki],
  M05_end: [M05.end],
  M05_recipe: [M05.end],
  [FINALE_ID]: [M05.end],
  M05_idle: [M05.line],
  M05_idle_cat: [M05.cat],
  M05_detected_cat: [M05.cat],
};

/**
 * P2-116: M05's instruction lines and the objectives during which each may show: the back alley (the brief), go up (the AC
 * units and the laundry line), quiet feet past the cat.
 */
export const M05_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M05_020: [M05.alley],
  M05_060: [M05.line],
  M05_070: [M05.line],
  M05_130: [M05.cat],
};

/** The hose's stream as a water flow zone (src/systems/water.ts), from the sweeper's `GuardInfo.hose`. */
export function hoseZone(h: { from: [number, number]; to: [number, number]; radius: number; strength: number; falloff: number; depth: number; floorY: number; on: boolean }): FlowZone {
  return { id: HOSE_ZONE, shape: { kind: 'stream', from: [h.from[0], h.from[1]], to: [h.to[0], h.to[1]], radius: h.radius }, floorY: h.floorY, depth: h.depth, strength: h.strength, falloff: h.falloff, active: h.on };
}

/** Reaction lines (`lineOk`): the hose push, the splash, the cat stirring and waking. */
const REACTIONS = new Set(['M05_050', 'M05_090', 'M05_100', 'M05_140', 'M05_280']);

/** The cat's states that count as "stirred" for the optional (any time it lifted its head). */
const STIRRED = new Set(['stirred', 'awake', 'crouch', 'pounce', 'land', 'caught']);
/** The kept mission fact (P2-173, `MissionScriptHost.keep`): the cat lifted its head this run. */
export const STIRRED_KEY = 'm05_cat_stirred';

/**
 * M05 director. In the arcade: spawns the street sweeper (his patrol along the north half of the floor) and, every step, turns
 * his hose stream into a water flow zone (`setWater`), which pushes a rat standing in it along the floor ahead of him; the
 * first push plays Haru's "Rain AND a firehose?". In the back alley: spawns the sleeping cat on the crates (`ALLEY_CAT`) and
 * Denki on the vent's ledge, plays the beat lines (the flood, the cat, the vent), "Cold! Cold! Cold!" when the rat wades into
 * the flood, the stir and wake lines from `cat:state`, Haru's relief once past the cat, and keeps track of whether the cat
 * ever stirred: if it never did, the optional "The cat never stirs." is marked when Denki is met (a raw mission event the
 * def turns into `markOptional`). At the end it emits `denki_recipe` (the menma crunch recipe, Denki's line in the finale).
 */
export function createM05Script(host: MissionScriptHost): MissionScript {
  const finale = outroFor('M05', composeFinale(m05Dialogue));
  registerDialogue(finale);
  const triggers = triggersOf(m05Dialogue);
  const fileDefs = defsFromFile(m05Dialogue);
  const known = new Set([...fileDefs.map((d) => d.id), finale.id]);
  const leads = leadsNow(instructionDialogues(fileDefs, M05_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M05_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M05_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M05_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  // The opening objective is not judged for pace (as M01's and M04's): Ginko's whole briefing plays first.
  const leadIn = leadInFits(M05_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M05.alley ? null : c;
  }, () => host.elapsed() - enteredAt);
  // Reactions to what just happened (the hose, the flood, the cat stirring or waking) play even when the beat is about to end:
  // they are about now, not about the beat (the beat clear rule would skip them right by the vent).
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M05_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  // Denki is built now (his body is meshed once per look, about 0.4 s: under the mission's loading screen, not mid run).
  const denki = new DenkiActor(DENKI_SPOT, DENKI_YAW);
  // P7-190: the outro's cast Denki stands in for this one while it plays.
  const offOutro = hideDuringOutro(host.bus, 'M05', denki.object);

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  const idleFired = new Set<string>();
  let ready: string | null = null;
  let regionDirty = true;
  const removers: Array<() => void> = [];
  let hoseSet = false;
  let hoseLoop: Vec3Tuple | null = null;
  // Event lines and the cat.
  let lastHose = -Infinity;
  let lastSplash = -Infinity;
  let lastStir = -Infinity;
  let wasWet = false;
  // P2-173: the cat stirring is a mission fact (`host.keep`), not only this script's: a catch remakes the script at the
  // checkpoint, and a woken cat must not give the optional back. The local covers a host that keeps nothing (tests).
  let stirredHere = false;
  const stirred = (): boolean => stirredHere || host.kept?.(STIRRED_KEY) === true;
  let passed = false;
  let calmSent = false;
  const gate = new AlleyGate();
  let gateSent = false;
  // P4-080: foam rings and a harder pull the moment the rat steps into the gate's water (`gate_warn`, once a run).
  const cue = new AlleyGateCue();
  let warnSent = false;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) if (known.has(id)) queue.say(id, beat);
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;

  const stopHose = (): void => {
    if (hoseSet) host.removeWater?.(HOSE_ZONE);
    hoseSet = false;
    if (hoseLoop) host.bus.emit('sfx:play', { id: 'sfx_hose_spray_loop', pos: hoseLoop, loop: 'stop' });
    hoseLoop = null;
  };

  const teardown = (): void => {
    stopHose();
    if (ready === ALLEY_ID) host.removeWater?.(GATE_PULL.id);
    for (const off of removers.splice(0)) off();
    ready = null;
  };

  /** The arcade: the sweeper and his hose. He is not removed with the rest (as M04's officer): a catch ends the run from inside his own step; the next region load clears him. */
  const setupArcade = (): void => {
    teardown();
    ready = ARCADE_ID;
    host.spawnActors([SWEEPER_SPAWN]);
  };

  /** The back alley: the cat asleep on the crates, Denki at the vent. */
  const setupAlley = (): void => {
    teardown();
    ready = ALLEY_ID;
    removers.push(host.spawnCats?.([ALLEY_CAT]) ?? (() => undefined));
    removers.push(host.addObject(denki.object));
    removers.push(host.addObject(cue.object));
    host.setWater?.(GATE_PULL);
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M05.alley:
        if (host.fresh) fire('start', beat);
        break;
      case M05.line:
        fire('beat:2', beat);
        break;
      case M05.cat:
        fire('beat:3', beat);
        break;
      case M05.denki:
        // Denki turns from his vent to Haru; the talk objective plays his lines. The cat never lifted its head: the optional.
        queue.clear();
        denki.faceTo(host.feet() ?? DENKI_MEET);
        if (!stirred() && !calmSent) {
          calmSent = true;
          host.bus.emit('mission:event', { type: 'cat_never_stirred', data: { source: 'm05' } });
        }
        break;
      case M05.end:
        queue.yieldStage(); // P7-190: the outro step: nothing more from our queue (the line on screen finishes)
        host.emit('denki_recipe', { dish: 'menma_crunch' });
        break;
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
      if (e.type !== 'objective_start') return;
      syncObjective();
      queue.step();
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    // The cat: a stir (Ginko: freeze), a wake (Ginko: run for the vent). Either one loses the optional.
    host.bus.on('cat:state', (e) => {
      if (e.id !== CAT_ID) return;
      if (STIRRED.has(e.to)) {
        stirredHere = true;
        host.keep?.(STIRRED_KEY);
      }
      const now = host.elapsed();
      if (e.to === 'stirred' && now - lastStir >= COOLDOWN.stir) {
        lastStir = now;
        host.emit('cat_stirred');
        fire('event:cat_stirred', beatNow());
      } else if (e.to === 'awake') {
        host.emit('cat_woke');
        // Urgent: the cat is about to pounce, so whatever this queue has on screen (Ginko's "Freeze") stops for the warning.
        if (cur === M05.cat) {
          queue.clear();
          host.dialogue.stop?.();
        }
        fire('event:cat_woke', beatNow());
      }
    }),
    host.bus.on('water:swept', (e) => {
      if (e.zone !== FLOOD_ZONE.id) return;
      host.emit('swept', { anchor: e.anchor });
    }),
  ];

  /** The hose: the sweeper's stream (his `GuardInfo.hose`) as a flow zone, every step; Haru's line on the first push. */
  const stepHose = (feet: Vec3Tuple | null): void => {
    const g = host.guards().find((x) => x.id === SWEEPER_ID);
    const h = g?.hose ?? null;
    if (!g || !h) {
      stopHose();
      return;
    }
    const zone = hoseZone(h);
    host.setWater?.(zone);
    hoseSet = true;
    if (!hoseLoop) {
      hoseLoop = [g.pos[0], g.pos[1] + 0.8, g.pos[2]];
      host.bus.emit('sfx:play', { id: 'sfx_hose_spray_loop', pos: hoseLoop, gain: 0.7, loop: 'start' });
    }
    if (!feet || !h.on || !sampleWater([zone], feet)) return;
    const now = host.elapsed();
    if (now - lastHose < COOLDOWN.hose) return;
    lastHose = now;
    host.emit('hose_push', { at: [feet[0], feet[1], feet[2]] });
    fire('event:hose_push', beatNow());
  };

  /**
   * The flood: between the landing and the vent it is a gate (P4-056): a rat in it is swept back to the last checkpoint (a
   * raw event the def turns into the `swept` fail). Past the vent, wading in it plays "Cold! Cold! Cold!" (and Ginko's "Out
   * of the water"), once per cooldown and per dip.
   */
  const stepFlood = (feet: Vec3Tuple | null, dt: number): void => {
    const wet = !!feet && sampleWater([FLOOD_ZONE], feet) !== null;
    // Stepped every step (its `wading` drives the cue after the trip too); it trips once.
    if (gate.step(feet, wet, dt) && !gateSent) {
      gateSent = true;
      host.bus.emit('mission:event', { type: SWEPT_EVENT, data: { source: 'm05', at: gate.at } });
    }
    cue.step(dt, feet, gate.wading);
    if (gate.wading && !warnSent && feet) {
      warnSent = true;
      host.emit('gate_warn', { at: [feet[0], feet[1], feet[2]] });
    }
    if (wet && !wasWet && feet && !inAlleyGate(feet)) {
      const now = host.elapsed();
      if (now - lastSplash >= COOLDOWN.splash) {
        lastSplash = now;
        host.emit('fell_in_water');
        fire('event:fell_in_water', beatNow());
      }
    }
    wasWet = wet;
  };

  /** Past the cat: on the vent's side of it (east), up off the floor, while it still sleeps. */
  const stepCat = (feet: Vec3Tuple | null): void => {
    if (passed || cur !== M05.cat || !feet) return;
    const cat = host.cats?.().find((c) => c.id === CAT_ID);
    if (!cat || cat.state !== 'asleep') return;
    if (feet[0] > cat.pos[0] + 0.05 && feet[1] > 0.4) {
      passed = true;
      host.emit('cat_passed');
      fire('event:cat_passed', beatNow());
    }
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
        if (region === ARCADE_ID) setupArcade();
        else if (region === ALLEY_ID) setupAlley();
        else if (ready !== null) teardown();
      }
      if (ready === ARCADE_ID) stepHose(feet);
      if (ready === ALLEY_ID) {
        stepFlood(feet, dt);
        stepCat(feet);
        denki.step(dt, feet);
      }
      queue.step();
      // Nudges for a player who waits a long time: the alley is a stairway (beat 2), the cat does not get sleepier (beat 3).
      const here = now - enteredAt;
      const once = (key: string, trigger: string): void => {
        if (idleFired.has(key)) return;
        idleFired.add(key);
        fire(trigger, beatNow());
      };
      if (cur === M05.line && here > 35 && !queue.busy) once('i35', 'idle:35');
      if (cur === M05.cat && here > 60 && !queue.busy) once('i60', 'idle:60');
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      teardown();
      offOutro();
      denki.dispose();
      cue.dispose();
    },
  };
}
