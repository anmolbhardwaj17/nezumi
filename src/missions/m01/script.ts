import m01Dialogue from '../../data/dialogue/M01.json';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { GoalEta } from '../runtime/eta';
import { BRIDGE, CHEST_GAP, NESTS, PIER, SHRINE, TRENCH } from '../../world/regions/den/layout';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { FloodCycle, FloodSound, type FloodCue } from './flood';
import { outroFor } from '../outro';

/** Objective ids of M01 (the def in `defs/M01.ts` builds the graph from these). */
export const M01 = { move: 'm01_move', climb: 'm01_climb', squeeze: 'm01_squeeze', pipe: 'm01_pipe', pups: 'm01_pups', end: 'm01_end' } as const;

/** Beat number (1 to 5, the finale is 6) of an objective id. */
export const BEAT_OF: Record<string, number> = { [M01.move]: 1, [M01.climb]: 2, [M01.squeeze]: 3, [M01.pipe]: 4, [M01.pups]: 5, [M01.end]: 6 };

/** The finale dialogue the `m01_end` objective plays: Ginko's closing lines, plus the "not one pup woke" line when it is true. */
export const FINALE_ID = 'M01_end_final';

const BEFORE_END = [M01.move, M01.climb, M01.squeeze, M01.pipe, M01.pups] as const;

/**
 * P2-116: the objectives during which each M01.json dialogue may START (it may wait in the queue only while one is
 * current). A dialogue that started is never cut mid sentence: its flavour lines finish, and only its instruction lines
 * (`M01_INSTRUCTIONS`) are skipped at their line boundary once their objective is over. The wake up spans the first climb
 * too, so Haru and Ginko's first exchange is not lost to a quick first step.
 */
export const M01_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M01_wake: [M01.move, M01.climb],
  M01_ladder: [M01.climb],
  M01_ladder_ledge: [M01.climb],
  M01_idle_stuck: [M01.climb],
  M01_shrine: [M01.squeeze],
  M01_squeeze: [M01.squeeze],
  M01_dais_drop: [M01.squeeze],
  M01_pipe: [M01.pipe],
  M01_pipe_balance: [M01.pipe],
  M01_fall: [M01.pipe],
  M01_pups: [M01.pups],
  M01_idle_sneak: [M01.pups],
  M01_rear_pups: [M01.pups],
  M01_pup_stir: BEFORE_END,
  M01_pup_woke: BEFORE_END,
  M01_end: [M01.end],
  M01_end_quiet: [M01.end],
  [FINALE_ID]: [M01.end],
};

/**
 * P2-116: the lines that tell the player what to do, by line id, and the objectives during which each may show (the action
 * words are checked against the objective texts in defs/lines.test.ts). The mission runtime logs any of them shown outside
 * (`debug.mission('lines')`, checked by verify).
 */
export const M01_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M01_040: [M01.move],
  M01_050: [M01.climb],
  M01_250: [M01.climb],
  M01_290: [M01.climb],
  M01_300: [M01.climb],
  M01_090: [M01.squeeze],
  M01_120: [M01.pipe],
  M01_130: [M01.pipe],
  M01_320: [M01.pipe],
  M01_160: [M01.pups],
  M01_170: [M01.pups],
  M01_260: [M01.pups],
};

export function composeFinale(file: unknown, _woken: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M01_end')?.lines ?? [];
  // P7-211: the outro runs 20 s or less: Ginko's "Not one pup woke" (M01_240, the file's M01_end_quiet) is cut; the results mark the optional.
  return { id: FINALE_ID, lines: end };
}

/** True when the rat stands on the wet pipe (so the flood never takes the pipe out from under it). */
export function onWetPipe(feet: readonly number[]): boolean {
  const [x = 0, y = 0, z = 0] = feet;
  return x >= BRIDGE.x0 && x <= BRIDGE.x1 && Math.abs(z - BRIDGE.z) < 0.07 && y > BRIDGE.topH * 0.5;
}

/** True when the rat is near the pups' nests (within `r` m of one, on the floor plan): where rearing up spots them (beat 5). */
export function nearPups(feet: readonly number[], r = 2.2): boolean {
  const [x = 0, , z = 0] = feet;
  return NESTS.pups.some((n) => Math.hypot(n.x - x, n.z - z) <= r);
}

/** True when the rat is down in the trench bed (it fell off the pipe). */
export function inTrench(feet: readonly number[]): boolean {
  const [x = 0, y = 0] = feet;
  return x > TRENCH.x0 + 0.02 && x < TRENCH.x1 - 0.02 && y < -0.05;
}

const COOLDOWN = { stir: 20, woke: 30, fell: 25, bark: 22 } as const;

/**
 * M01 director. Plays Ginko's lines from the triggers in M01.json, floods the pipe on a cycle during beat 4, sends the
 * rat back to the last checkpoint when it falls into the trench, and reacts to the pups' wake meters (a woken pup counts
 * as a detection, which is what the optional objective "do not wake any pups" and the grade read).
 *
 * P2-066 (the new movement): beat 2 adds the double jump to the dais ledge (`event:ladder_ledge`), beat 3 opens with the
 * long drop off the dais and its roll (`event:dais_drop`), beat 4 plays the balance lines the moment the rat steps onto the
 * wet pipe (`event:pipe_balance`), beat 5 asks for a rear up over the nest rims (`event:rear_pups`) and logs the mission
 * event `pups_spotted` when the rat rears near the pups.
 */
export function createM01Script(host: MissionScriptHost): MissionScript {
  const triggers = triggersOf(m01Dialogue);
  const known = new Set(defsFromFile(m01Dialogue).map((d) => d.id));
  // P2-129: a dialogue with the current objective's instruction plays first; leftover lines of earlier beats finish only the line on screen.
  const leads = leadsNow(instructionDialogues(defsFromFile(m01Dialogue), M01_INSTRUCTIONS), () => host.current());
  // A long story line does not start just before the rat reaches the goal (it would hold the next beat's instruction back).
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M01_INSTRUCTIONS, () => host.current());
  // P2-138: the first instruction of a beat is never skipped as "about to be done" (it may have waited behind a leftover line).
  const given = new GivenInstructions(M01_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M01_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  // A lead-in line before the beat's instruction plays only when the instruction still starts within the pace limit (the
  // opening beat is not judged: the wake up story comes first there).
  const leadIn = leadInFits(M01_INSTRUCTIONS, () => { const c = host.current(); return c === M01.move ? null : c; }, () => host.elapsed() - enteredAt);
  // P2-066: "Long drop. Roll when you land" only while the rat is still up on the dais (stale once it dropped); Haru's answer
  // follows only when Ginko's line played.
  let daisSaid = false;
  const daisOk = (line: FilterLine): boolean => {
    if (line.id === 'M01_340') {
      const f = host.feet();
      daisSaid = !!f && f[1] > SHRINE.h - 0.15;
      return daisSaid;
    }
    return line.id === 'M01_350' ? daisSaid : true;
  };
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => daisOk(line) && instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines);
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M01_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });
  const flood = new FloodCycle();
  const floodSound = new FloodSound();
  let floodOn = false;
  const sent = { level: -1, blocked: false };
  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let lastStir = -Infinity;
  let lastWoke = -Infinity;
  let lastFell = -Infinity;
  let lastBark = host.elapsed();
  let barkIndex = 0;
  let pipeLines = false;
  let spotted = false;
  const idleFired = new Set<string>();
  registerDialogue(outroFor('M01', composeFinale(m01Dialogue, false)));

  const isAmbient = (trigger: string): boolean => trigger === 'ai:idle' || trigger === 'idle:30' || trigger === 'idle:60';
  /** Queues what the file plays on `trigger`. Ambient barks only play when the stage is quiet. */
  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (isAmbient(trigger)) {
        if (queue.bark(id)) lastBark = host.elapsed();
        break; // one mumble at a time
      }
      queue.say(id, beat);
    }
  };

  const sendFlood = (level: number, blocked: boolean, force = false): void => {
    if (!force && Math.abs(level - sent.level) < 0.02 && blocked === sent.blocked) return;
    sent.level = level;
    sent.blocked = blocked;
    host.bus.emit('world:flood', { level, blocked });
  };

  const playCues = (cues: FloodCue[]): void => {
    const pos: [number, number, number] = [(BRIDGE.x0 + BRIDGE.x1) / 2, 0, BRIDGE.z];
    for (const c of cues) host.bus.emit('sfx:play', { id: c.id, pos, ...(c.gain !== undefined ? { gain: c.gain } : {}), ...(c.loop ? { loop: c.loop } : {}) });
  };

  const enter = (id: string, prev: string | null): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    floodOn = id === M01.pipe;
    if (!floodOn) playCues(floodSound.reset());
    switch (id) {
      case M01.move:
        if (host.fresh && prev === null) fire('start', beat);
        break;
      case M01.climb:
        fire('beat:2', beat);
        // P2-066: the dais is 70 cm now: the ladder, or a double jump and a grab of its edge.
        fire('event:ladder_ledge', beat);
        break;
      case M01.squeeze: {
        if (prev === M01.climb) fire('event:reached_shrine', beat);
        // P2-066: on the dais (after the climb or at its checkpoint) the way down is a 70 cm drop: the landing roll.
        const f = host.feet();
        if (f && f[1] > SHRINE.h - 0.15) fire('event:dais_drop', beat);
        fire('beat:3', beat);
        break;
      }
      case M01.pipe:
        flood.reset();
        pipeLines = false;
        fire('beat:4', beat);
        break;
      case M01.pups:
        sendFlood(0, false, true);
        spotted = false;
        fire('beat:5', beat);
        fire('event:rear_pups', beat);
        break;
      case M01.end:
        queue.yieldStage(); // P7-190: the outro step: nothing more from our queue (the line on screen finishes)
        break;
    }
  };

  const fell = (): void => {
    const now = host.elapsed();
    if (now - lastFell < 3) return;
    const again = now - lastFell > COOLDOWN.fell;
    lastFell = now;
    host.emit('fell', {});
    if (again) fire('event:fell', 4);
    host.placePlayer(host.checkpointAnchor());
    flood.reset();
    playCues(floodSound.reset());
    sendFlood(0, false, true);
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

  // The objective changed: enter the new beat at once, in the step it changed (P2-129), so its instruction is waiting before
  // the dialogue system reaches the end of the line on screen; a stale line is cut at once (P2-116).
  const offObjective = host.bus.on('mission:event', (e) => {
    if (e.type !== 'objective_start') return;
    syncObjective();
    queue.step();
  });

  // P2-066: the balance lines play when the rat steps onto the wet pipe (once per try of beat 4).
  const offMode = host.bus.on('player:mode', (e) => {
    if (e.to !== 'balance' || cur !== M01.pipe || pipeLines) return;
    const f = host.feet();
    if (!f || !onWetPipe(f)) return;
    pipeLines = true;
    fire('event:pipe_balance', BEAT_OF[M01.pipe] ?? 4);
  });
  // P2-066: reared up near the nests in beat 5, the rat sees over their rims: the pups are spotted.
  const offRear = host.bus.on('player:rear', (e) => {
    if (!e.up || cur !== M01.pups || spotted) return;
    const f = host.feet();
    if (!f || !nearPups(f)) return;
    spotted = true;
    host.emit('pups_spotted', {});
  });

  // P4-059: the squeeze step ends on the real crawl through Miso's drawer slot, out of its east mouth (`b`), never on a place
  // alone (the chest top is closed by her stock now, but a step judged by position counted any way round).
  let throughEast = false;
  const offSqueeze = host.bus.on('player:squeezed', (e) => {
    if (e.gap !== CHEST_GAP.id) return;
    throughEast = e.to === 'b';
  });

  const offPups = host.bus.on('pup:state', (e) => {
    const now = host.elapsed();
    const beat = BEAT_OF[cur ?? ''] ?? 5;
    if (e.event === 'stirred' && now - lastStir > COOLDOWN.stir) {
      lastStir = now;
      fire('ai:suspicious', beat);
      fire('event:pup_stirred', beat);
    } else if (e.event === 'woke') {
      registerDialogue(outroFor('M01', composeFinale(m01Dialogue, true)));
      // A woken pup is the only "detection" of M01: the results, the grade and the optional objective read it.
      host.bus.emit('mission:event', { type: 'detected', data: { by: e.id } });
      if (now - lastWoke > COOLDOWN.woke) {
        lastWoke = now;
        fire('event:pup_woke', beat);
      }
    }
  });

  return {
    step(dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      queue.step();
      const feet = host.feet();
      if (cur === M01.squeeze && throughEast && feet && feet[0] > PIER.x1) {
        throughEast = false;
        host.complete(M01.squeeze);
      }
      if (floodOn && feet) {
        flood.update(dt);
        playCues(floodSound.step(flood.phase, flood.blocked));
        sendFlood(flood.level, flood.blocked && !onWetPipe(feet));
        if (inTrench(feet)) fell();
      }
      // Gentle nudges when the player is stuck, and sleepy mumbles around the pups.
      const beat = BEAT_OF[cur ?? ''] ?? 0;
      const here = now - enteredAt;
      const once = (key: string, trigger: string): void => {
        if (idleFired.has(key)) return;
        idleFired.add(key);
        fire(trigger, beat);
      };
      if (beat === 2 && here > 25) once('i25', 'idle:25'); // "Look up. Look around. Then climb.": the climb beat only
      if (beat === 5 && here > 40) once('i40', 'idle:40');
      if (beat === 5 && here > 30) once('i30', 'idle:30');
      if (beat >= 1 && beat <= 5 && here > 60) once('i60', 'idle:60');
      if (beat === 5 && now - lastBark > COOLDOWN.bark && !queue.busy) {
        // alternate the two sleepy mumbles of ai:idle
        const ids = triggers['ai:idle'] ?? [];
        const id = ids[barkIndex++ % Math.max(1, ids.length)];
        lastBark = now;
        if (id && known.has(id)) queue.bark(id);
      }
    },
    dispose(): void {
      offGiven();
      offMode();
      offRear();
      offPups();
      offSqueeze();
      offObjective();
      queue.clear();
      playCues(floodSound.reset());
      sendFlood(0, false, true);
    },
  };
}
