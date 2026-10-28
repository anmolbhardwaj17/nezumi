import * as THREE from 'three';
import m09Dialogue from '../../data/dialogue/M09.json';
import type { Vec3Tuple } from '../../core/events';
import type { GuardAct } from '../../actors/ai/guard';
import type { DialogueDef } from '../../narrative/dialogue';
import { barkId, type BarkState } from '../../narrative/barks';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { CAPSULE, createCapsuleKit, type CapsuleKit } from '../m04/capsule';
import { cupCapsuleMesh } from '../m04/script';
import { createCansKit, type CansKit } from './cans';
import {
  ARCADE_ID, BEAT_OF, BIKE_CHECK, BIKE_CHECK_SECONDS, BIKE_SPAWN, COOLDOWN, COVER_RADIUS, CUP_POS, EV, LURE_MEMORY, LURE_MIN, M09, MACHINE, MACHINE_SEARCH, MACHINE_SEARCH_SECONDS,
  MORI_ID, MORI_SPAWN, NOREN_RADIUS, SUSPICIOUS_KEY, WRAPPER_AT, WRAPPER_CUT,
} from './data';
import { createWrapperKit, type WrapperKit } from './wrapper';
import { notebookPageMount } from '../../actors/human/items';
import { HUMAN_VARIANTS } from '../../actors/human/params';
import { SHOTENGAI_HIDE_SPOTS } from '../../world/regions/shotengai/layout';

/** P4-057: the two hide spots the hide step names (both roomy: they take the capsule too). */
const M09_HIDES: readonly Vec3Tuple[] = SHOTENGAI_HIDE_SPOTS.filter((h) => h.id === 'hide_umbrella_stand' || h.id === 'hide_shutter_gap').map((h) => [h.pos[0], h.pos[1], h.pos[2]] as Vec3Tuple);
/** The hide spot nearer to the feet (the hide step's marker). */
const nearestHide = (feet: Vec3Tuple): Vec3Tuple | null => {
  let best: Vec3Tuple | null = null;
  for (const h of M09_HIDES) if (!best || Math.hypot(h[0] - feet[0], h[2] - feet[2]) < Math.hypot(best[0] - feet[0], best[2] - feet[2])) best = h;
  return best;
};

/** The closing dialogue: Ginko and Haru (M09_end), and when Mori never became suspicious Haru's "He did not even look up" after it. */
export const FINALE_ID = 'M09_end_final';

/** The two halves of M09_suspicious (beat 3): Ginko's "Hide. Now." as the beat starts, Haru's "He is looking at the machine" once he does. */
export const M09_COMPOSED = { hide: 'M09_suspicious_hide', looks: 'M09_suspicious_looks' } as const;

export function composeFinale(file: unknown, calm: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M09_end')?.lines ?? [];
  const extra = calm ? (defs.get('M09_never_suspicious')?.lines ?? []) : [];
  return { id: FINALE_ID, lines: [...end, ...extra] };
}

export function composeSuspicious(file: unknown): DialogueDef[] {
  const lines = defsFromFile(file).find((d) => d.id === 'M09_suspicious')?.lines ?? [];
  const find = (id: string) => lines.filter((l) => (l as { id?: string }).id === id);
  return [
    { id: M09_COMPOSED.hide, lines: find('M09_120') },
    { id: M09_COMPOSED.looks, lines: find('M09_110') },
  ];
}

/**
 * Mori's barks: the file's (M09_b01 to M09_b05, by their `ai:<state>` trigger) under the ids the bark system asks for
 * (`CH1_bark_mori_<state>`), so he says "Dare da!", not the generic fallback.
 */
const BARK_STATES: Record<string, BarkState> = {
  'ai:suspicious': 'suspicious',
  'ai:investigating': 'investigating',
  'ai:alert': 'alert',
  'ai:lost': 'lost',
  'ai:back_to_work': 'back_to_work',
};
export function moriBarks(file: unknown): DialogueDef[] {
  const barks = (file as { barks?: Array<{ id: string; speaker: string; text: string; trigger: string; romaji?: string; meaning?: string; voice?: string; emotion?: string }> }).barks ?? [];
  const out: DialogueDef[] = [];
  for (const b of barks) {
    const state = BARK_STATES[b.trigger];
    if (!state || b.speaker !== 'mori') continue;
    const { trigger: _t, ...line } = b;
    out.push({ id: barkId('mori', state), lines: [line as DialogueDef['lines'][number]] });
  }
  return out;
}

const BEFORE_CAPSULE = [M09.lure, M09.capsule] as const;
const CAPSULE_OUT = [M09.hide, M09.escape] as const;

/**
 * P2-116: the objectives during which each M09.json dialogue may start. `M09_suspicious` is played as its two composed
 * halves and `M09_end` with `M09_never_suspicious` as the composed finale; they are listed so the table covers the file.
 * The wrapper lines are the cutscene's (it plays them in its second shot).
 */
export const M09_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M09_watch: [M09.watch, M09.wrapper],
  M09_wrapper: [M09.wrapper],
  M09_lure_lesson: [M09.lure],
  M09_idle_lure: [M09.lure],
  M09_lured: [M09.capsule],
  M09_retrieve: [M09.capsule],
  M09_idle: [M09.capsule],
  M09_picked: [M09.hide],
  M09_suspicious: [M09.hide],
  [M09_COMPOSED.hide]: [M09.hide],
  [M09_COMPOSED.looks]: [M09.hide],
  M09_hiding: [M09.hide],
  M09_spotted: [...BEFORE_CAPSULE, ...CAPSULE_OUT],
  M09_escape: [M09.escape],
  M09_end: [M09.end],
  M09_never_suspicious: [M09.end],
  [FINALE_ID]: [M09.end],
};

/**
 * P2-116: M09's instruction lines and the objectives during which each may show: the lure lesson (P2-162 `lure_lesson`),
 * "Go, now" once he is lured (`mori_lured`, the retrieve's instruction), "Hide. Now." and "Back to the noren".
 */
export const M09_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M09_210: [M09.lure],
  M09_220: [M09.lure],
  M09_240: [M09.capsule],
  M09_120: [M09.hide],
  M09_150: [M09.escape],
};

/** Reaction lines that play even when their beat is about to end: Ginko's "He has you". */
const REACTIONS = new Set(['M09_140']);

/**
 * The cutscene's choreography for Mori (seconds into it): bend for the wrapper (shot 1, at his shoes), take it at the cut
 * to shot 2 (2.7 s, the shot's length), then turn round to the arcade and study it on his notebook.
 */
export const CUT_TIMES = { reach: 0.4, take: 2.7, stand: 2.9 } as const;
/** His right hand's reach point (root frame: forward, height) and how the wrapper sits in each hand (socket frame). */
const REACH = { z: 0.42, y: 0.12, amount: 0.78 } as const;
const IN_RIGHT = { pos: [0.0, -0.03, 0.04] as Vec3Tuple, rot: [0.4, 0.3, 0.2] as Vec3Tuple };
/** On the notebook's open page in his left hand (`notebookPageMount`), a little turned. */
const IN_LEFT = ((): { pos: Vec3Tuple; rot: Vec3Tuple } => {
  const hold = HUMAN_VARIANTS.mori.holdL?.pose ?? { arm: 0.5, ab: -0.25, elbow: 1.05 };
  const m = notebookPageMount('L', hold, 0.005, 0.01);
  const q = m.quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.25));
  const e = new THREE.Euler().setFromQuaternion(q);
  return { pos: [m.pos.x, m.pos.y, m.pos.z], rot: [e.x, e.y, e.z] };
})();
/** Mori's states that mean he is back at work (not looking at a noise, not checking the bikes, not chasing). */
const AT_WORK = new Set(['patrol', 'idle', 'return']);
/** States that are Mori being suspicious of the rat (the optional) unless a lure sent him. */
const WARY = new Set(['suspicious', 'investigate', 'alert']);
/** The escape: the noren, within this (m) of its anchor with the capsule in the mouth. */

/**
 * M09 director (P2-033). The arcade at night in heavy rain: Inspector Mori at the tobacco machine (his flashlight in the coin
 * return), the bicycle officer's laps, the capsule M04 left in the coin return (M04's still mesh, a Take prompt), M04's chewed
 * wrapper on the cardboard, three empty cans on the crate east of the bikes. Beat 1: the rat watches from behind the bike rack
 * while Ginko names him, then the wrapper cutscene (Mori bends, takes the wrapper, frowns over it: a staged act, `actGuard`).
 * Beat 2: the lure (a squeak lure or a knocked can he goes to look at, 3 m or more from the machine: `mori_lured`); after his
 * look round he checks the parked bikes (a tipped search, his flashlight sweeping); the capsule is taken (into the mouth,
 * `carryProp`). Beat 3: once he is back at work he finds the cup empty and searches the three spots round the machine; the
 * beat ends when he gives up (hidden in the umbrella stand or the shutter gap: both roomy, they take the capsule too). An
 * alert while the capsule is in the mouth fails the run (`capsule_seen`, the M04 rule). Beat 4: back to the noren with it.
 * Optional: Mori never becomes suspicious (any suspicion, investigation or alert of his that a lure did not cause, kept for
 * the run with `host.keep`).
 */
export function createM09Script(host: MissionScriptHost): MissionScript {
  for (const d of composeSuspicious(m09Dialogue)) registerDialogue(d);
  registerDialogue(composeFinale(m09Dialogue, false));
  for (const d of moriBarks(m09Dialogue)) registerDialogue(d);
  const triggers = triggersOf(m09Dialogue);
  const fileDefs = defsFromFile(m09Dialogue);
  const composed = [...Object.values(M09_COMPOSED), FINALE_ID];
  const known = new Set([...fileDefs.map((d) => d.id), ...composed]);
  const leads = leadsNow(instructionDialogues([...fileDefs, ...composeSuspicious(m09Dialogue)], M09_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M09_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M09_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M09_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  // The opening objective is not judged for pace (as M01's): the watch lines play while the rat creeps to its cover.
  const leadIn = leadInFits(M09_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M09.watch ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M09_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  let capsuleKit: CapsuleKit | null = null;
  let cansKit: CansKit | null = null;
  let wrapper: WrapperKit | null = null;
  let cupMesh: THREE.Object3D | null = null;
  let inCup = false;
  let takeAsked = false;
  let carrying = false;
  let lying: Vec3Tuple | null = null;
  // The cutscene: seconds into it (null: not playing) and the phase Mori's act is in.
  let cutT: number | null = null;
  let cutPhase = -1;
  let wrapperHeld: 'R' | 'L' | null = null;
  // Lures and Mori's walks.
  let lastLure = -Infinity;
  let lureFrom: 'squeak' | 'knock' | null = null;
  let tip: 'bikes' | 'machine' | null = null;
  let bikeCheck: 'none' | 'pending' | 'done' = 'none';
  let machineSearch: 'none' | 'on' | 'done' = 'none';
  let lastAlert = -Infinity;
  let hidingLine = false;
  /** Where the feet have stood still since (beat 1 waits for the rat to stop at the cover). */
  let still: { at: Vec3Tuple; since: number } | null = null;
  let calmSent = false;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) if (known.has(id)) queue.say(id, beat);
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const done = (id: string): boolean => host.done().includes(id);
  const holding = (): boolean => (host.carrying ? host.carrying() === CAPSULE.id : carrying);
  const suspicious = (): boolean => host.kept?.(SUSPICIOUS_KEY) === true;
  const mori = () => host.guards().find((g) => g.id === MORI_ID) ?? null;
  const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

  const act = (a: GuardAct | null): void => {
    host.actGuard?.(MORI_ID, a);
  };
  /** The wrapper in Mori's hand (`L`: over his notebook, studied), or on the cardboard where Haru dropped it. */
  const wrapperTo = (where: 'R' | 'L' | 'floor'): void => {
    if (!wrapper) return;
    // Pressed flat on the notebook page under his thumb; curled as Haru left it anywhere else.
    wrapper.object.scale.set(1, where === 'L' ? 0.25 : 1, 1);
    if (where === 'floor') {
      wrapper.object.removeFromParent();
      wrapper.object.position.set(...WRAPPER_AT);
      wrapper.object.rotation.set(0, 0.5, 0);
      removers.push(host.addObject(wrapper.object));
      wrapperHeld = null;
      return;
    }
    const fit = where === 'R' ? IN_RIGHT : IN_LEFT;
    wrapperHeld = where;
    act({ state: 'idle', hold: { side: where, object: wrapper.object, pos: fit.pos, rot: fit.rot } });
  };

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    capsuleKit?.dispose();
    capsuleKit = null;
    cansKit?.dispose();
    cansKit = null;
    wrapper?.dispose();
    wrapper = null;
    cupMesh = null;
    inCup = false;
    lying = null;
    ready = null;
  };

  /** The arcade: Mori and the officer, the wrapper, the cans, the capsule in the cup (or back in the mouth after a restart). */
  const setupArcade = (feet: Vec3Tuple): void => {
    teardown();
    ready = ARCADE_ID;
    // The guards are not removed with the rest (as M04's officer): a catch ends the run from inside a guard's own step; the
    // next region load clears them with the whole guard system.
    host.spawnActors([MORI_SPAWN, BIKE_SPAWN]);
    wrapper = createWrapperKit();
    if (done(M09.wrapper)) {
      wrapperTo('L');
      act(null);
    } else wrapperTo('floor');
    cansKit = createCansKit();
    removers.push(host.addProps(cansKit.specs()));
    capsuleKit = createCapsuleKit();
    if (!done(M09.capsule)) {
      cupMesh = cupCapsuleMesh(capsuleKit);
      removers.push(host.addObject(cupMesh));
      inCup = true;
      removers.push(
        host.addInteractable({
          id: 'm09_take_capsule',
          kind: 'generic',
          pos: CUP_POS,
          radius: 0.2,
          prompt: 'Take',
          needsFreeMouth: true,
          enabled: () => inCup && cur === M09.capsule,
          use: () => {
            takeAsked = true;
          },
        }),
      );
    } else if (!done(M09.end)) giveCapsule(feet);
  };

  /** The capsule straight into the mouth (taken from the cup, or given back after a checkpoint restart). */
  const giveCapsule = (feet: Vec3Tuple): void => {
    if (!capsuleKit) return;
    capsuleKit.setLying(false);
    const spec = capsuleKit.spec(feet, 0);
    if (host.carryProp) {
      removers.push(host.carryProp(spec));
      carrying = true;
    } else {
      // A host that cannot put it in the mouth (script tests): it lies at the rat's feet.
      removers.push(host.addProps([spec]));
      capsuleKit.setLying(true);
      lying = feet;
    }
  };

  const take = (feet: Vec3Tuple): void => {
    takeAsked = false;
    if (!inCup || cur !== M09.capsule) return;
    inCup = false;
    cupMesh?.removeFromParent();
    host.bus.emit('sfx:play', { id: 'sfx_rat_pickup', pos: CUP_POS });
    giveCapsule(feet);
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M09.watch:
        if (host.fresh) fire('start', beat);
        break;
      case M09.wrapper:
        // The cutscene plays its own lines: the watch lines still queued give way (the one on screen finishes).
        queue.clear();
        break;
      case M09.lure:
        host.emit(EV.lureLesson);
        fire(`event:${EV.lureLesson}`, beat);
        break;
      case M09.capsule:
        // "He is checking the noise. Go, now." (the instruction, it leads), then the retrieve lines.
        fire(`event:${EV.lured}`, beat);
        fire('beat:2', beat);
        break;
      case M09.hide:
        queue.say(M09_COMPOSED.hide, beat);
        host.emit(EV.picked);
        fire(`event:${EV.picked}`, beat);
        break;
      case M09.escape:
        fire('beat:4', beat);
        break;
      case M09.end: {
        // The closing lines are played by the talk objective; Haru's "He did not even look up" when Mori stayed calm.
        queue.clear();
        const calm = !suspicious();
        registerDialogue(composeFinale(m09Dialogue, calm));
        if (calm && !calmSent) {
          calmSent = true;
          host.bus.emit('mission:event', { type: EV.never, data: { source: 'm09' } });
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

  /** A lure noise of the rat's: a squeak lure, or a prop it knocked off (a can ringing on the tile). */
  const isLure = (e: { kind: string; lure?: boolean; source?: string }): boolean => e.lure === true || (e.kind === 'knock' && !!e.source && e.source !== 'player' && !e.source.startsWith('human:'));

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      // The capsule rule (the M04 rule): an alert (a raw `detected`) while the mouth holds the capsule.
      const data = (e.data ?? {}) as { source?: string; by?: string };
      if (e.type !== 'detected' || data.source === 'mission' || !holding()) return;
      host.bus.emit('mission:event', { type: 'capsule_seen', data: { source: 'm09', by: data.by ?? null } });
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('noise:emit', (e) => {
      if (!isLure(e)) return;
      lastLure = host.elapsed();
      lureFrom = e.kind === 'squeak' ? 'squeak' : 'knock';
    }),
    host.bus.on('ai:state', (e) => {
      if (e.id !== MORI_ID) return;
      const now = host.elapsed();
      const lured = e.reason === 'heard' && now - lastLure <= LURE_MEMORY;
      // The optional: any suspicion of his a lure did not cause (a tipped search is the script's, not his suspicion).
      if (WARY.has(e.to) && e.reason !== 'tipped' && !lured && !suspicious()) {
        host.keep?.(SUSPICIOUS_KEY);
        host.emit(EV.suspicious, { to: e.to, reason: e.reason });
      }
      if (e.to === 'alert' && !holding() && now - lastAlert >= COOLDOWN.alert) {
        lastAlert = now;
        host.emit(EV.alert);
        queue.clear();
        fire(`event:${EV.alert}`, beatNow());
      }
      // The lure beat: he goes to look at a lure noise far enough from the machine.
      if (cur === M09.lure && e.to === 'investigate' && lured) {
        const g = mori();
        const goal = g?.goal ?? g?.lastKnown ?? null;
        if (goal && flat(goal, MACHINE) >= LURE_MIN) {
          host.emit(EV.lured, { by: lureFrom, at: goal });
          bikeCheck = 'pending';
          host.complete(M09.lure);
        }
      }
      // His tipped searches end (the bikes, or the machine: beat 3 is over when he gives up there).
      if (e.from === 'search' && tip) {
        const was = tip;
        tip = null;
        if (was === 'machine' && e.to !== 'alert') {
          machineSearch = 'done';
          host.emit(EV.gaveUp);
          if (cur === M09.hide) host.complete(M09.hide);
        }
      }
    }),
    host.bus.on('player:hide', (e) => {
      if (!e.hidden || cur !== M09.hide) return;
      host.emit(EV.hiding, { spot: e.spot });
      if (e.spot === 'hide_umbrella_stand' && !hidingLine) {
        hidingLine = true;
        fire(`event:${EV.hiding}`, beatNow());
      }
    }),
    host.bus.on('item:pickup', (e) => {
      if (e.id !== CAPSULE.id) return;
      carrying = true;
      lying = null;
      capsuleKit?.setLying(false);
    }),
    host.bus.on('item:drop', (e) => {
      if (e.id !== CAPSULE.id) return;
      carrying = false;
      lying = [e.pos[0], 0, e.pos[2]];
      capsuleKit?.setLying(true);
    }),
    host.bus.on('item:deliver', (e) => {
      // Put back in the coin return: it is there again to take (the cup's still mesh, the Take prompt).
      if (e.id !== CAPSULE.id) return;
      carrying = false;
      lying = null;
      if (cupMesh && ready === ARCADE_ID) {
        removers.push(host.addObject(cupMesh));
        inCup = true;
      }
    }),
    host.bus.on('cutscene:start', (e) => {
      if (e.id !== WRAPPER_CUT) return;
      cutT = 0;
      cutPhase = -1;
      host.emit(EV.wrapper);
    }),
    host.bus.on('cutscene:end', (e) => {
      if (e.id !== WRAPPER_CUT) return;
      // Skipped or over: the end state (the wrapper in his hand, tucked into the notebook), and back to his work at the machine.
      cutT = null;
      if (wrapperHeld !== 'L') wrapperTo('L');
      act(null);
    }),
  ];

  /** Mori's act in the wrapper cutscene, by the seconds into it. */
  const stepCut = (dt: number): void => {
    if (cutT === null || ready !== ARCADE_ID) return;
    cutT += dt;
    const phase = cutT < CUT_TIMES.reach ? 0 : cutT < CUT_TIMES.take ? 1 : cutT < CUT_TIMES.stand ? 2 : 3;
    if (phase === cutPhase) return;
    cutPhase = phase;
    const reach: GuardAct = { state: 'reach', amount: REACH.amount, target: { z: REACH.z, y: REACH.y }, yaw: 0 };
    if (phase === 0) act({ state: 'idle', yaw: 0 });
    else if (phase === 1) act(reach);
    else if (phase === 2) {
      // The wrapper into his flashlight hand, still bent over the cardboard.
      wrapperTo('R');
      act(reach);
    }
    // Up, and round to the arcade: he lays it on his notebook and studies it.
    else {
      wrapperTo('L');
      act({ state: 'idle', yaw: Math.PI });
    }
  };

  /** Mori's walks the beats ask for: the bikes after his look at the lure, the machine once the capsule is gone. */
  const stepMori = (): void => {
    if (ready !== ARCADE_ID) return;
    const g = mori();
    if (!g || g.caught) return;
    if (bikeCheck === 'pending' && tip === null && AT_WORK.has(g.state)) {
      bikeCheck = 'done';
      // Only when the lure took him out to the bikes (a look nearer the machine ends with him back at it).
      if (flat(g.pos, MACHINE) >= LURE_MIN - 0.5 && host.tipGuard(MORI_ID, BIKE_CHECK, BIKE_CHECK_SECONDS)) {
        tip = 'bikes';
        host.emit(EV.checksBikes);
      }
    }
    if (cur === M09.hide && machineSearch === 'none' && tip === null && AT_WORK.has(g.state) && host.tipGuard(MORI_ID, MACHINE_SEARCH, MACHINE_SEARCH_SECONDS)) {
      tip = 'machine';
      machineSearch = 'on';
      host.emit(EV.searching);
      queue.say(M09_COMPOSED.looks, beatNow());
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
        if (region === ARCADE_ID) setupArcade(feet);
        else if (ready !== null) teardown();
      }
      if (takeAsked && feet) take(feet);
      stepCut(dt);
      stepMori();
      // Beat 1: settled at the cover behind the bike rack (stopped there: the cutscene takes the controls) once Ginko has
      // named him (or after a while), the cutscene.
      if (cur === M09.watch && feet) {
        const cover = host.anchor('m09_cover');
        const moved = still ? flat(feet, still.at) : Infinity;
        if (!still || moved > 0.01) still = { at: [...feet], since: now };
        const there = cover !== null && flat(feet, cover) <= COVER_RADIUS && now - still.since >= 0.4;
        if (there && ((!queue.busy && !host.dialogue.active) || now - enteredAt > 25)) host.complete(M09.watch);
      }
      // Beat 4: at the noren with the capsule in the mouth.
      if (cur === M09.escape && feet && holding()) {
        const noren = host.anchor('ramen_noren');
        if (noren && flat(feet, noren) <= NOREN_RADIUS) host.complete(M09.escape);
      }
      queue.step();
      // The marker: a capsule dropped on the floor (the cup and the noren are the objectives' own markers); P4-057: while hiding,
      // else the nearer of the two hide spots (the umbrella stand or the shutter gap).
      host.setMarker(lying && (cur === M09.hide || cur === M09.escape) ? [lying[0], 0, lying[2]] : cur === M09.hide && feet ? nearestHide(feet) : null);
      // Nudges for a player who waits a long time.
      const here = now - enteredAt;
      const once = (key: string, trigger: string): void => {
        if (idleFired.has(key)) return;
        idleFired.add(key);
        fire(trigger, beatNow());
      };
      if (cur === M09.lure && here > 50 && !queue.busy) once('i50', 'idle:50');
      if (cur === M09.capsule && here > 30 && !queue.busy) once('i30', 'idle:30');
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      act(null);
      teardown();
    },
  };
}

