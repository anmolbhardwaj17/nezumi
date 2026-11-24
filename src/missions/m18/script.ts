import m18Dialogue from '../../data/dialogue/M18.json';
import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, DROP_ALL, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { ROOF_PARTS, WALKWAY, type RoofPartId } from '../../world/regions/shotengai/layout';
import { FLOOD_ZONE, WEST_LANDING } from '../../world/regions/back_alley/layout';
import { sampleWater } from '../../systems/water';
import { AlleyGate, GATE_PULL } from '../alleyGate';
import { AlleyGateCue } from '../alleyGateCue';
import { DenkiActor } from '../m05/denki';
import { AC4_TOP, AC5_TOP, ALLEY_ID, ARCADE_ID, BEAT_OF, BODY_UP, COIL_DECK, CP_ZONE, DENKI_ROOF, DENKI_ROOF_YAW, EV, FALL_OFF, GATE_EV, IDLE_NUDGE, KEEP, M18, NO_FALLS, ON_ROOF, PART_IDS, PART_REACH, PARTS, partAt, WORKER_ID, WORKER_NEAR, WORKER_SPAWN } from './data';
import { createPartKit, type PartKit } from './parts';
import { ROOF_HINTS, hookPoint, roofGuide, type RoofHintId } from './roofGuide';
import { GoalRingFx, type RingLook } from '../../ui/hud/goalRing3d';
import { hideDuringOutro, outroFor } from '../outro';

/**
 * Dialogue the script composes from M18.json: the end talk at the vent (Denki's "The spring, the bead, the coil!", "Thread-Line,
 * upgraded", Haru's "Never. Probably.", then Obaa Miso's hachimaki); with no fall all run, Denki's "No falls! The legend of
 * Haru grows." first. The outro `M18_outro` (the objective `m18_end`) plays it.
 */
export const FINALE_ID = 'M18_end_final';

export function composeFinale(file: unknown, noFalls: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const pick = (id: string, ...ids: string[]) => (defs.get(id)?.lines ?? []).filter((l) => ids.includes(l.id ?? ''));
  // P7-210: the outro runs 20 s or less: the hand over (M18_220) and Haru's two hachimaki lines are cut; with no fall all run
  // the praise takes the place of Haru's "Never. Probably." (M18_240).
  const nofall = noFalls ? (defs.get('M18_nofall')?.lines ?? []) : [];
  return { id: FINALE_ID, lines: [...nofall, ...pick('M18_end', 'M18_230', ...(noFalls ? [] : ['M18_240'])), ...pick('M18_hachimaki', 'M18_250')] };
}

/** The opening at the vent in one dialogue, so Denki's "I built a thing!" comes before his explanation (M18_open, then M18_explain). */
export const OPEN_ID = 'M18_open_final';

export function composeOpening(file: unknown): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  return { id: OPEN_ID, lines: [...(defs.get('M18_open')?.lines ?? []), ...(defs.get('M18_explain')?.lines ?? [])] };
}

/**
 * The zip beat ends when Denki's "It works!" (`M18_test_ok`, the course's end) is over, or this long (s) after the landing when
 * it never started (a line still on screen holds it back).
 */
export const TEST_OK_ID = 'M18_test_ok';
export const TEST_OK_MAX = 7;
/** The worker's mutters (M18.json barks `idle:30`, `idle:55`): seconds after the rat first got onto the roof, within earshot (m). */
const MUTTERS = [30, 55] as const;
const MUTTER_NEAR = 8;

/** The hook beat ends when the swing's cheer (`M18_swing`) is over, or this long (s) after the landing on AC5. */
export const CHEER_ID = 'M18_swing';
export const CHEER_MAX = 6;

const COURSE = [M18.hook, M18.zip] as const;
const ROOF = [M18.roof, M18.parts] as const;
const ALL = [M18.hook, M18.zip, M18.roof, M18.parts, M18.back] as const;

/**
 * P2-116: the objectives during which each M18.json dialogue may start. The course's lines on the course (its end's "It works"
 * as the roof beat starts), the parts' lines on the roof, the return's on the way back, the end talk on the end.
 */
export const M18_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M18_open: [M18.hook],
  M18_explain: [M18.hook],
  [OPEN_ID]: [M18.hook],
  M18_hook: [M18.hook],
  M18_swing: [...COURSE],
  M18_laundry: [M18.zip],
  M18_fell: [...ALL],
  M18_test_ok: [M18.zip, M18.roof],
  M18_parts: [...ROOF],
  M18_spring: [M18.parts, M18.back],
  M18_led: [M18.parts, M18.back],
  M18_coil: [M18.parts, M18.back],
  M18_worker: [M18.parts],
  M18_worker_near: [M18.parts],
  M18_worker_gone: [M18.parts],
  M18_return: [M18.back],
  M18_caught: [...ROOF, M18.back],
  M18_retry: [...ALL],
  M18_idle: [...COURSE, M18.parts],
  M18_end: [M18.end],
  M18_hachimaki: [M18.end],
  M18_nofall: [M18.end],
  [FINALE_ID]: [M18.end],
};

/**
 * P2-116: M18's instruction lines: "See that AC hook?" and "Let go at the top!" (the hook; the opening's "Throw the hook" and
 * "Test it on the laundry line" are the opening story, before the hook's own), "Clip on and ride the laundry line!" (the zip), the three parts and "Use the
 * hooks" (the roof), "Stay out of his beam", "Down, behind the vent", "Go, quietly" (the parts), "Back to Denki", "Find shade
 * and wait", the idle "Think of the angle!".
 */
export const M18_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M18_080: [M18.hook],
  M18_090: [M18.hook],
  M18_060: [M18.zip],
  M18_130: [...ROOF],
  M18_140: [...ROOF],
  M18_180: [M18.parts],
  M18_190: [M18.parts],
  M18_200: [M18.parts],
  M18_210: [M18.back],
  M18_290: [...ROOF, M18.back],
  M18_310: [...COURSE, M18.parts],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M18_070', 'M18_090', 'M18_100', 'M18_110', 'M18_120', 'M18_150', 'M18_160', 'M18_170', 'M18_190', 'M18_200', 'M18_290']);

/**
 * P7-172: the halo on the next part's hook (the goal ring's look, small and lying round the screw eye), so the hook itself
 * is marked in the world, not only by the HUD icon. It shares the goal ring's programs (no new shader mid run).
 */
export const HOOK_HALO_LOOK: RingLook = { color: 0xff9e3d, min: 0.04, max: 0.1, band: 0.014, pulse: 1.6, name: 'm18_hook_halo', billboard: true };
/**
 * P7-203: the halo stands up facing the camera round the screw eye (it lay flat: from the walkway's far end it was a sliver).
 * Its top stays under the tie (the eye's shank is 0.046 m from the eye to the tie's underside).
 */
export const HOOK_HALO_R = 0.06;
/** The screw eye's ring stands this far over the hook point (`threadLineView.ts` HOOK.eye): the halo lies round it. */
const EYE_UP = 0.011;

const flat = (a: Vec3Tuple, b: readonly number[]): number => Math.hypot(a[0] - (b[0] ?? 0), a[2] - (b[2] ?? 0));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * M18 director. Back alley (night, clear): Denki hands Haru the Thread-Line (the def lends it for the run) at the vent; the
 * test course: the hook beat ends standing on AC5's top (only a swing on the course's hook gets there), the zip beat when a
 * ride on the laundry zip line ends. The arcade roof walkway: the maintenance worker (his headlamp, his lamp checks, the
 * catwalk only), the three parts on their junction boxes (each taken when the rat's body comes within `PART_REACH`: only on a
 * hook's line), his near and passed lines, the HUD marker on the nearest part left. Over the whole run: falls (a landing 1 m
 * or more below where the air time began, or a knock out) for Denki's line and the optional, the finale with or without "No
 * falls", the hachimaki line at the end.
 */
export function createM18Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m18Dialogue);
  const triggers = triggersOf(m18Dialogue);
  const barkIds = new Set(((m18Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), FINALE_ID, OPEN_ID]);
  let fell = host.kept?.(KEEP.fell) === true;
  registerDialogue(outroFor('M18', composeFinale(m18Dialogue, !fell)));
  registerDialogue(composeOpening(m18Dialogue));
  const leads = leadsNow(instructionDialogues(fileDefs, M18_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M18_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M18_INSTRUCTIONS);
  let cheerOn: string | null = null;
  const offGiven = host.bus.on('dialogue:line', (e) => {
    given.shown(e.line);
    if (e.dialogue === TEST_OK_ID) testOkOn = true;
    cheerOn = e.dialogue === CHEER_ID ? CHEER_ID : null;
  });
  /** The swing's cheer is on screen or still waiting in the queue. */
  const cheerBusy = (): boolean => cheerOn !== null || queue.waiting.includes(CHEER_ID);
  const offEnd = host.bus.on('dialogue:end', (e) => {
    if (e.id === TEST_OK_ID) testOkDone = true;
    if (e.id === CHEER_ID) cheerOn = null;
    // The idle nudge counts from the end of the opening talk (heard out at the vent, nothing to do yet).
    if (e.id === OPEN_ID) progressAt = host.elapsed();
  });
  const clear = beatClear(M18_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M18_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M18.hook ? null : c;
  }, () => host.elapsed() - enteredAt);
  // P4-074: Denki speaks in person: on his vent's sill in the alley (`MissionDef.cast`) or at the roof hatch from the way back
  // (his DenkiActor). His lines that would play anywhere else (a fall, a retry, an idle nudge on the roof) are skipped.
  const denkiHere = (): boolean => host.region() === ALLEY_ID || denkiOff !== null;
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean =>
    (line.speaker !== 'denki' || denkiHere()) && ((line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines)));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M18_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  // The course: the line's last target (a hook or a zip line), a zip ride ended (waiting for its landing).
  let lastTarget: string | null = null;
  let zipEnded = false;
  let acrossAt: number | null = null;
  let courseAt: number | null = null;
  let testOkOn = false;
  let testOkDone = false;
  // Falls: where the air time began.
  let airFrom: number | null = null;
  let lastMode = 'ground';
  // The roof: the parts' meshes this load, the worker's near state.
  let kit: PartKit | null = null;
  const partOff = new Map<RoofPartId, () => void>();
  const taken = new Set<RoofPartId>(PART_IDS.filter((k) => host.kept?.(KEEP.part(k)) === true));
  let near = false;
  let nearAt = -Infinity;
  let hidden = false;
  let roofAt: number | null = null;
  let lastSeen = -Infinity;
  // P7-172: the parts step told a step at a time (`roofGuide`): the hint shown, the halo on the next hook.
  let halo: GoalRingFx | null = null;
  let hintShown: RoofHintId | null = null;
  // P4-056: the flooded floor's gate (swept back to the checkpoint), a fall off the roof, the zone checkpoints raised.
  const gate = new AlleyGate();
  let gateSent = false;
  // P4-080: foam rings and a harder pull the moment the rat steps into the gate's water (`gate_warn`, once a run).
  const cue = new AlleyGateCue();
  let warnSent = false;
  const zones = new Set<string>();
  // P4-056: Denki meets Haru on the roof walkway with the parts (built now, under the loading screen, as M05's).
  const denki = new DenkiActor(DENKI_ROOF, DENKI_ROOF_YAW);
  // P7-190: the outro's cast Denki stands in for this one while it plays.
  const offOutro = hideDuringOutro(host.bus, 'M18', denki.object);
  let denkiOff: (() => void) | null = null;
  /** A zone checkpoint (`CP_ZONE`), once per run of this script: the runtime keeps only a newer one. */
  const zone = (id: string): void => {
    if (zones.has(id)) return;
    zones.add(id);
    host.bus.emit('mission:event', { type: 'checkpoint', data: { id, source: 'm18' } });
  };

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
    if (ready === ALLEY_ID) host.removeWater?.(GATE_PULL.id);
    for (const off of removers.splice(0)) off();
    partOff.clear();
    kit?.dispose();
    kit = null;
    halo?.dispose();
    halo = null;
    hintShown = null;
    near = false;
    ready = null;
    denkiOff = null;
    host.setMarker(null);
  };

  /** The arcade: the worker on the walkway, the parts not taken yet on their boxes. */
  const setupArcade = (): void => {
    teardown();
    ready = ARCADE_ID;
    removers.push(host.spawnActors([WORKER_SPAWN]));
    const hf = new GoalRingFx(HOOK_HALO_LOOK);
    hf.set(null, 0);
    halo = hf;
    removers.push(host.addObject(hf.object));
    const k = createPartKit();
    kit = k;
    for (const id of PART_IDS) {
      if (taken.has(id)) continue;
      const box = ROOF_PARTS[id].box;
      const item = ROOF_PARTS[id].item;
      // P4-056: the wire coil lies on the walkway grating (`COIL_DECK`), the others on their boxes.
      const obj = id === 'coil' ? k.place(id, COIL_DECK, 1.1) : k.place(id, [item[0], box.c[1] + box.s[1] / 2, item[2]], id === 'spring' ? 0.5 : 0);
      const off = host.addObject(obj);
      let gone = false;
      const remove = (): void => {
        if (!gone) off();
        gone = true;
      };
      partOff.set(id, remove);
      removers.push(remove);
    }
  };

  const setupAlley = (): void => {
    teardown();
    ready = ALLEY_ID;
    removers.push(host.addObject(cue.object));
    host.setWater?.(GATE_PULL);
  };

  /**
   * P7-172: the parts step, one step at a time in the route's order (`roofGuide`): the hint says what to do and where (wait
   * for the worker's lamp check, stand under the marked hook, press the gadget, swing to the part, back and let go), the HUD
   * marker sits on the deck spot under the next hook, then on the hook itself, then on the part while on its line, and the
   * halo marks the hook in the world. Off the parts step: the objective's own marker and hint.
   */
  const guideStep = (feet: Vec3Tuple): void => {
    if (ready !== ARCADE_ID || cur !== M18.parts) {
      halo?.set(null, 0);
      if (hintShown !== null) host.setHint?.(null);
      hintShown = null;
      return host.setMarker(null);
    }
    const line = lastMode === 'swing' && lastTarget?.startsWith('hook_roof_') ? lastTarget : null;
    const w = host.guards().find((g) => g.id === WORKER_ID) ?? null;
    const g = roofGuide({ taken, feet, line, worker: w }, partAt);
    if (g.hint !== hintShown) {
      hintShown = g.hint;
      host.setHint?.(ROOF_HINTS[g.hint]);
    }
    host.setMarker(g.marker);
    const hp = g.halo ? hookPoint(g.halo) : null;
    halo?.set(hp ? { pos: hp, radius: HOOK_HALO_R, floorY: hp[1] + EYE_UP } : null, host.elapsed());
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M18.hook:
        // Denki's "I built a thing!", then his and Ginko's explanation (only the explanation after a restart).
        if (host.fresh) queue.say(OPEN_ID, beat);
        else fire('beat:1', beat);
        break;
      case M18.zip:
        // On AC5's top: the laundry zip line is next.
        once(EV.laundry);
        break;
      case M18.roof:
        fire('beat:2', beat);
        break;
      case M18.parts:
        fire('beat:3', beat);
        break;
      case M18.back:
        fire('beat:4', beat);
        showDenki();
        break;
      case M18.end:
        // The outro plays the composed end talk (the hachimaki in it): no fall all run marks the optional (a raw event
        // for the def's onEvent; the runtime's own `mission` events never reach it).
        queue.yieldStage(); // P7-190: the outro step: nothing more from our queue (the line on screen finishes)
        if (!fell) host.bus.emit('mission:event', { type: NO_FALLS.id, data: { source: 'm18' } });
        host.emit(EV.hachimaki);
        showDenki();
        denki.faceTo(host.feet() ?? DENKI_ROOF);
        break;
    }
  };

  /** Denki on the walkway's east end (the arcade loaded, the parts in). */
  const showDenki = (): void => {
    if (ready !== ARCADE_ID || denkiOff) return;
    const off = host.addObject(denki.object);
    let gone = false;
    denkiOff = (): void => {
      if (!gone) off();
      gone = true;
    };
    removers.push(denkiOff);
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

  const onFall = (data: Record<string, unknown>): void => {
    host.emit(EV.fell, data);
    if (!fell) {
      fell = true;
      host.keep?.(KEEP.fell);
      registerDialogue(outroFor('M18', composeFinale(m18Dialogue, false)));
    }
    if (!said.has(EV.fell)) {
      said.add(EV.fell);
      fire(`event:${EV.fell}`, beatNow());
    }
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      const data = (e.data ?? {}) as { source?: string };
      if (data.source === 'mission' || e.type !== 'detected') return;
      // Seen (the worker's headlamp, anyone): Ginko's "He saw you. Find shade and wait.", not more than every 20 s.
      const now = host.elapsed();
      if (now - lastSeen < 20) return;
      lastSeen = now;
      queue.clear();
      host.dialogue.stop?.();
      fire('event:detected', beatNow());
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('player:hide', (e) => {
      hidden = e.hidden;
    }),
    host.bus.on('player:gadget', (e) => {
      lastTarget = e.target;
    }),
    host.bus.on('player:mode', (e) => {
      // The air time begins (a fall is measured from here); any hold on something (a line, a pole, a wall) ends it.
      const feet = host.feet();
      if (e.to === 'air') airFrom = feet ? feet[1] : null;
      else if (e.to !== 'ground') airFrom = null;
      if (e.to === 'swing' && e.reason === 'hook_grab') {
        progressAt = host.elapsed();
        host.emit(EV.hookSwing, { hook: lastTarget });
        // The course's first swing: Denki's "Swing! Let go at the top!" and Haru's "Trust the spring".
        if (ready === ALLEY_ID && !said.has(EV.hookSwing)) {
          said.add(EV.hookSwing);
          fire(`event:${EV.hookSwing}`, beatNow());
        }
      }
      if (e.to === 'zip' && e.reason === 'zip_grab') {
        progressAt = host.elapsed();
        host.emit(EV.zipRide, { line: lastTarget });
      }
      if (lastMode === 'zip' && e.to !== 'zip' && lastTarget === 'laundry_zip') zipEnded = true;
      lastMode = e.to;
    }),
    // A fall: a landing 1 m or more below where the air time began (a jump's own rise is no fall), or a knock out.
    host.bus.on('player:land', (e) => {
      const from = airFrom ?? e.pos[1] + e.height;
      airFrom = null;
      if (from - e.pos[1] >= NO_FALLS.height - 1e-6) onFall({ height: Number((from - e.pos[1]).toFixed(2)) });
      // P4-056: off a roof swing (or the walkway) onto the arcade floor while the parts are out: back to the checkpoint.
      if (ready === ARCADE_ID && (cur === M18.parts || cur === M18.back) && from - e.pos[1] >= FALL_OFF - 1e-6 && !gateSent) {
        gateSent = true;
        host.bus.emit('mission:event', { type: GATE_EV.fellOff, data: { source: 'm18', at: [...e.pos], height: Number((from - e.pos[1]).toFixed(2)) } });
      }
    }),
    host.bus.on('player:knockout', (e) => onFall({ height: Number(e.height.toFixed(2)), cause: e.cause })),
  ];

  /** The course: AC4's top (the hook's line), AC5's top after the swing, the zip ride's end. */
  const stepAlley = (feet: Vec3Tuple): void => {
    const grounded = lastMode === 'ground';
    // P4-056: the flooded floor between the landing and the vent sweeps a rat back to the last checkpoint.
    // Stepped every step (its `wading` drives the cue after the trip too); it trips once.
    if (gate.step(feet, sampleWater([FLOOD_ZONE], feet) !== null, stepDt) && !gateSent) {
      gateSent = true;
      host.bus.emit('mission:event', { type: GATE_EV.swept, data: { source: 'm18', at: gate.at } });
    }
    cue.step(stepDt, feet, gate.wading);
    if (gate.wading && !warnSent) {
      warnSent = true;
      host.emit('gate_warn', { at: [feet[0], feet[1], feet[2]] });
    }
    if (cur === M18.hook && grounded && Math.abs(feet[1] - AC4_TOP.y) < 0.06 && feet[0] > AC4_TOP.x0 - 0.05 && feet[0] < AC4_TOP.x1 + 0.05 && feet[2] > 0.9) {
      once(EV.acHook);
      // P4-056: up on AC4 by the hook: the checkpoint before the swing.
      zone(CP_ZONE.ac4);
    }
    // On AC5's top (only the swing gets there): the hook beat ends once the swing's cheer (Denki's "Let go at the top!" and
    // Haru's "Trust the spring") is over, so the zip's instruction starts on time.
    if (cur === M18.hook && acrossAt === null && grounded && Math.abs(feet[1] - AC5_TOP.y) < 0.06 && feet[0] > AC5_TOP.x0 - 0.05 && feet[0] < AC5_TOP.x1 + 0.05 && feet[2] < AC5_TOP.z1 + 0.03) {
      progressAt = host.elapsed();
      acrossAt = host.elapsed();
    }
    if (cur === M18.hook && acrossAt !== null && (!cheerBusy() || host.elapsed() - acrossAt >= CHEER_MAX)) {
      progressAt = host.elapsed();
      host.complete(M18.hook);
    }
    // Off the zip line and standing: the test course is done. Denki's "It works!" closes the beat (the roof's instruction then
    // starts on time).
    const now = host.elapsed();
    // The ride ends on the arcade's back landing (P4-056: a drop off the line into the flood is the gate's, not the course's end).
    const onLanding = feet[0] < WEST_LANDING.x1 + 0.05 && feet[1] > WEST_LANDING.top - 0.05;
    if (cur === M18.zip && zipEnded && grounded && !onLanding) zipEnded = false;
    if (cur === M18.zip && zipEnded && grounded && courseAt === null) {
      progressAt = now;
      zipEnded = false;
      courseAt = now;
      // The course's lines still waiting (the swing's cheer) are stale now: "It works!" is next.
      queue.dropBefore(DROP_ALL);
      once(EV.courseComplete);
    }
    if (cur === M18.zip && courseAt !== null && (testOkDone || (!testOkOn && now - courseAt >= TEST_OK_MAX))) {
      progressAt = now;
      host.complete(M18.zip);
    }
  };

  /** The roof: the parts within reach of the body, the worker coming near and going, the marker. */
  const stepArcade = (feet: Vec3Tuple): void => {
    const body: Vec3Tuple = [feet[0], feet[1] + BODY_UP, feet[2]];
    for (const k of PART_IDS) {
      if (taken.has(k)) continue;
      const it = partAt(k);
      // The spring and the LED bead are in reach only from a hook's line (the walkway cannot reach them); the coil from the deck.
      if (Math.hypot(body[0] - it[0], body[1] - it[1], body[2] - it[2]) > PART_REACH) continue;
      taken.add(k);
      host.keep?.(KEEP.part(k));
      partOff.get(k)?.();
      host.bus.emit('sfx:play', { id: 'sfx_rat_pickup', pos: [it[0], it[1], it[2]] });
      progressAt = host.elapsed();
      // Haru's line for it; the wire coil's ("That is the last one") only when it is the last of the three.
      if (k === 'coil' && taken.size < PART_IDS.length) host.emit(PARTS[k].event, { part: PARTS[k].part });
      else event(PARTS[k].event, { part: PARTS[k].part });
    }
    if (cur === M18.parts && PART_IDS.every((k) => taken.has(k))) {
      progressAt = host.elapsed();
      host.complete(M18.parts);
    }
    // P4-056: a checkpoint after each part while more are left, once Haru stands on the walkway again (the walkway's east end).
    const onDeck = lastMode === 'ground' && Math.abs(feet[1] - WALKWAY.top) < 0.06;
    if (cur === M18.parts && onDeck && taken.size >= 1 && taken.size < PART_IDS.length) zone(CP_ZONE.part1);
    if (cur === M18.parts && onDeck && taken.size >= 2 && taken.size < PART_IDS.length) zone(CP_ZONE.part2);
    if (denkiOff) denki.step(stepDt, feet);
    guideStep(feet);
    // The worker turns this way while the rat is up on the walkway: "Down, behind the vent"; then "He is past".
    const now = host.elapsed();
    const w = host.guards().find((g) => g.id === WORKER_ID);
    if (!w || cur !== M18.parts) return;
    // His two mutters (M18.json barks, `idle:30` and `idle:55`): after that long on the roof, while he is calm and in earshot.
    if (feet[1] > ON_ROOF.y) roofAt ??= now;
    if (roofAt !== null && (w.state === 'idle' || w.state === 'patrol') && flat(feet, w.pos) < MUTTER_NEAR) {
      for (const sec of MUTTERS) {
        if (now - roofAt < sec || said.has(`idle:${sec}`)) continue;
        said.add(`idle:${sec}`);
        fire(`idle:${sec}`, beatNow());
      }
    }
    // Tucked in under the vent he is out of it: no "turns your way" (and a pass is said once he is gone).
    const onRoof = feet[1] > ON_ROOF.y && !hidden;
    const d = flat(feet, w.pos);
    const toRat = Math.atan2(feet[0] - w.pos[0], feet[2] - w.pos[2]);
    const facing = Math.abs(wrap(toRat - w.yaw)) < WORKER_NEAR.cone;
    if (!near && onRoof && d < WORKER_NEAR.dist && facing && now - nearAt > 15) {
      near = true;
      nearAt = now;
      event(EV.workerNear, { dist: Number(d.toFixed(2)) });
    } else if (near && (d > WORKER_NEAR.passed || !facing) && now - nearAt > 3) {
      near = false;
      event(EV.workerPassed, { dist: Number(d.toFixed(2)) });
    }
  };

  let stepDt = 0;
  return {
    step(dt: number): void {
      stepDt = dt;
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
      if (feet && ready === ALLEY_ID) stepAlley(feet);
      if (feet && ready === ARCADE_ID) stepArcade(feet);
      queue.step();
      if (cur && (cur === M18.hook || cur === M18.zip || cur === M18.parts) && now - progressAt > IDLE_NUDGE && !queue.busy && !idleFired.has(cur)) {
        idleFired.add(cur);
        fire(`idle:${IDLE_NUDGE}`, beatNow());
      }
    },
    // P2-164: the worker and the parts come the moment the arcade loads (built and compiled with the region on a trip).
    arrivalFor: (region: string) => {
      if (region !== ARCADE_ID) return null;
      return {
        actors: [WORKER_SPAWN],
        warm: (): { objects: Object3D[]; dispose(): void } => {
          const k = createPartKit();
          return { objects: PART_IDS.map((id) => k.place(id, partAt(id))), dispose: () => k.dispose() };
        },
      };
    },
    dispose(): void {
      offGiven();
      offEnd();
      for (const off of offs) off();
      queue.clear();
      teardown();
      offOutro();
      denki.dispose();
      cue.dispose();
    },
  };
}
