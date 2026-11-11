import * as THREE from 'three';
import m04Dialogue from '../../data/dialogue/M04.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { CAPSULE, createCapsuleKit, type CapsuleKit } from './capsule';
import { ARCADE_ID, BEAT_OF, BIKE_SPAWN, CAPSULE_SPOT, CAPSULE_YAW, CUP_CAPSULE, DROP_ID, KITCHEN_ID, LOUD_STEP, M04, OFFICER_ID } from './data';

/**
 * Dialogues composed from the file's lines (P2-021): Ginko's "Out through the kitchen. Slip under the noren." is said in the
 * kitchen (beat 2), Haru's "The arcade at night..." and Ginko's answer when the rat is out in the arcade (beat 3).
 */
export const M04_COMPOSED = { go: 'M04_noren_go', arcade: 'M04_noren_arcade' } as const;

export function composeNoren(file: unknown): DialogueDef[] {
  const lines = defsFromFile(file).find((d) => d.id === 'M04_noren')?.lines ?? [];
  return [
    { id: M04_COMPOSED.go, lines: lines.slice(0, 1) },
    { id: M04_COMPOSED.arcade, lines: lines.slice(1) },
  ];
}

/**
 * The in-cup capsule's turn: its long axis (local x) points out of the machine (world -z, the machine's front faces the
 * arcade's middle) and tips up by `CUP_CAPSULE.pitch`.
 */
export function cupCapsuleQuat(): THREE.Quaternion {
  const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), CUP_CAPSULE.pitch);
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  return yaw.multiply(pitch);
}

/**
 * P2-170: the delivered capsule as it sits in the coin return (a still mesh from `kit`: no glint, pushed in end first, the
 * front cap over the cup's lip). M09 (P2-033) finds it there.
 */
export function cupCapsuleMesh(kit: CapsuleKit): THREE.Object3D {
  const mesh = kit.spec([0, 0, 0], 0).mesh;
  mesh.getObjectByName('m04_capsule_glint')?.removeFromParent(); // the glint is the floor's, never the cup's
  mesh.quaternion.copy(cupCapsuleQuat());
  const dir = new THREE.Vector3(1, 0, 0).applyQuaternion(mesh.quaternion);
  mesh.position.set(...CUP_CAPSULE.back).addScaledVector(dir, CAPSULE.length / 2);
  mesh.name = 'm04_capsule_in_cup';
  return mesh;
}

const CARRYING = [M04.noren, M04.row, M04.drop] as const;
const IN_ARCADE = [M04.row, M04.drop, M04.back] as const;

/**
 * P2-116: the objectives during which each M04.json dialogue may start (see `M02_LINE_OBJECTIVES`). `M04_noren` itself is
 * played as its two composed halves; `M04_seen` is never played (the caught flow's toast says it and the run goes back to
 * the checkpoint at once), it is listed so the table covers the file.
 */
export const M04_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M04_brief: [M04.pipe, M04.capsule],
  M04_picked: [M04.noren],
  M04_noren: [M04.noren],
  [M04_COMPOSED.go]: [M04.noren],
  [M04_COMPOSED.arcade]: [M04.row],
  M04_tight: CARRYING,
  M04_row: [M04.row],
  M04_loud: IN_ARCADE,
  M04_quiet: IN_ARCADE,
  M04_bike: IN_ARCADE,
  M04_seen: CARRYING,
  M04_drop: [M04.drop],
  M04_delivered: [M04.back],
  M04_back: [M04.back],
  M04_end: [M04.end],
  M04_idle: [M04.row, M04.drop],
  M04_idle_slow: [M04.row, M04.drop],
};

/**
 * P2-116: M04's instruction lines and the objectives during which each may show. "Plan the route, then sneak" is the
 * opening objective's (sneak past the pups to the pipe); the noren and the coin return each get theirs as the beat starts.
 */
export const M04_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M04_060: [M04.pipe],
  M04_090: [M04.noren],
  M04_200: [M04.drop],
};

const COOLDOWN = { tight: 15, loud: 45, bike: 40 } as const;

/**
 * M04 director. In the den and the connector only Ginko's briefing. When the kitchen loads it lays the capsule by the floor
 * drain (until it has been picked up); when the arcade loads it spawns the bicycle patrol (one lap a minute) and, while the
 * capsule is picked up and not delivered, puts it straight into the rat's mouth (a carry does not survive the noren link or a
 * checkpoint load). It plays the file's lines on the beats and events, keeps the HUD marker on a capsule that lies on the
 * floor, and turns an alert (any AI's `detected`) while the rat carries the capsule into the mission event `capsule_seen`,
 * which fails the run (decisions.md 2026-10-07, the M04 capsule rule).
 */
export function createM04Script(host: MissionScriptHost): MissionScript {
  const composed = composeNoren(m04Dialogue);
  for (const d of composed) registerDialogue(d);
  const triggers = triggersOf(m04Dialogue);
  const fileDefs = defsFromFile(m04Dialogue);
  const known = new Set([...fileDefs.map((d) => d.id), ...composed.map((d) => d.id)]);
  const leads = leadsNow(instructionDialogues([...fileDefs, ...composed], M04_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M04_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M04_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M04_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  // The opening objective is not judged for pace (as M01's): Ginko's whole briefing plays before "Plan the route, then sneak".
  const leadIn = leadInFits(M04_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M04.pipe ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines);
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M04_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  const idleFired = new Set<string>();
  // Region content.
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  let kit: CapsuleKit | null = null;
  /** Where the capsule lies on the floor of the current region (null: in the mouth, delivered or not here). */
  let lying: Vec3Tuple | null = null;
  let carrying = false;
  // Event lines.
  let lastTight = -Infinity;
  let lastLoud = -Infinity;
  let loudCount = 0;
  let quietDone = false;
  let lastBike = -Infinity;
  let bikeCount = 0;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) if (known.has(id)) queue.say(id, beat);
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const done = (id: string): boolean => host.done().includes(id);
  const holding = (): boolean => (host.carrying ? host.carrying() === CAPSULE.id : carrying);

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    kit?.dispose();
    kit = null;
    lying = null;
    ready = null;
  };

  /** The kitchen: the capsule by the drain until it has been picked up. */
  const setupKitchen = (): void => {
    teardown();
    ready = KITCHEN_ID;
    if (done(M04.capsule)) return;
    kit = createCapsuleKit();
    removers.push(host.addProps([kit.spec(CAPSULE_SPOT, CAPSULE_YAW)]));
    kit.setLying(true);
    lying = CAPSULE_SPOT;
  };

  /** P2-170: the delivered capsule stays in the coin return (a still mesh, no prop: nothing to pick up or knock out). */
  let inCup = false;
  const showInCup = (): void => {
    if (inCup) return;
    inCup = true;
    const cupKit = createCapsuleKit();
    const off = host.addObject(cupCapsuleMesh(cupKit));
    removers.push(() => {
      off();
      cupKit.dispose();
      inCup = false;
    });
  };

  /** The arcade: the bicycle patrol, and the capsule back in the mouth while it is on its way to the coin return. */
  const setupArcade = (feet: Vec3Tuple): void => {
    teardown();
    ready = ARCADE_ID;
    // The officer is not removed with the rest (as M02's cook): a catch ends the run from inside his own step; the next
    // region load clears him with the whole guard system.
    host.spawnActors([BIKE_SPAWN]);
    if (done(M04.drop)) showInCup();
    if (!done(M04.capsule) || done(M04.drop)) return;
    kit = createCapsuleKit();
    kit.setLying(false);
    const spec = kit.spec(feet, 0);
    if (host.carryProp) {
      removers.push(host.carryProp(spec));
      carrying = true;
    } else {
      // A host that cannot put it in the mouth (script tests): it lies at the rat's feet.
      removers.push(host.addProps([spec]));
      kit.setLying(true);
      lying = feet;
    }
  };

  const enter = (id: string, prev: string | null): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M04.pipe:
        if (host.fresh && prev === null) fire('start', beat);
        break;
      case M04.noren:
        // The capsule was just picked up: Ginko's "Out through the kitchen" (the instruction, it leads) and Haru weighing it.
        queue.say(M04_COMPOSED.go, beat);
        if (prev === M04.capsule && host.region() === KITCHEN_ID) {
          host.emit('capsule_picked');
          fire('event:capsule_picked', beat);
        }
        break;
      case M04.row:
        // Out under the noren: Haru's first look at the arcade, then Ginko on the vending row, the officer and the floors.
        queue.say(M04_COMPOSED.arcade, beat);
        fire('beat:3', beat);
        break;
      case M04.drop:
        fire('beat:4', beat);
        break;
      case M04.back:
        // The delivery finished beat 4: Haru's "Delivered!" and Ginko's answer, then "Back to the noren".
        fire('event:capsule_delivered', beat);
        fire('beat:5', beat);
        break;
      case M04.end:
        queue.yieldStage(); // P7-190: the outro step: nothing more from our queue (the line on screen finishes)
        break;
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    const prev = cur;
    cur = c;
    enteredAt = host.elapsed();
    idleFired.clear();
    eta.update(null, enteredAt);
    if (c) enter(c, prev);
  };

  const inArcadeBeat = (): boolean => cur !== null && (IN_ARCADE as readonly string[]).includes(cur);

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type !== 'objective_start') return;
      syncObjective();
      queue.step();
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('item:pickup', (e) => {
      if (e.id !== CAPSULE.id) return;
      carrying = true;
      lying = null;
      kit?.setLying(false);
    }),
    host.bus.on('item:drop', (e) => {
      if (e.id !== CAPSULE.id) return;
      carrying = false;
      lying = [e.pos[0], 0, e.pos[2]];
      kit?.setLying(true);
    }),
    host.bus.on('item:deliver', (e) => {
      if (e.id !== CAPSULE.id || e.at !== DROP_ID) return;
      carrying = false;
      lying = null;
      if (ready === ARCADE_ID) showInCup();
      host.emit('capsule_delivered');
    }),
    // Rule two: the capsule is wider than Haru, no squeeze gap takes her with it.
    host.bus.on('player:blocked', (e) => {
      if (e.verb !== 'squeeze' || e.reason !== 'bulky' || !holding()) return;
      host.emit('capsule_too_big');
      const now = host.elapsed();
      if (now - lastTight < COOLDOWN.tight) return;
      lastTight = now;
      fire('event:capsule_too_big', beatNow());
    }),
    // Surface noise (beat 3 on): a loud step on wet tile or tin, and the first soft one on cardboard. Only when Ginko is
    // not talking: a scolding queued behind the beat's story lines would arrive long after the step.
    host.bus.on('noise:emit', (e) => {
      if (e.source !== 'player' || e.kind !== 'step' || !inArcadeBeat()) return;
      const now = host.elapsed();
      if ((e.surface === 'tile' || e.surface === 'metal') && e.radius >= LOUD_STEP) {
        if (loudCount >= 2 || now - lastLoud < COOLDOWN.loud || queue.busy) return;
        lastLoud = now;
        loudCount++;
        host.emit('loud_step', { radius: e.radius, surface: e.surface });
        fire('event:loud_step', beatNow());
      } else if (e.surface === 'cardboard' && !quietDone && !queue.busy) {
        quietDone = true;
        host.emit('quiet_step', { radius: e.radius });
        fire('event:quiet_step', beatNow());
      }
    }),
    // The bell: the officer is about to ride in.
    host.bus.on('ai:bike', (e) => {
      if (e.id !== OFFICER_ID || e.phase !== 'bell' || !inArcadeBeat()) return;
      const now = host.elapsed();
      host.emit('officer_passing', { lap: e.lap });
      if (bikeCount >= 2 || now - lastBike < COOLDOWN.bike) return;
      lastBike = now;
      bikeCount++;
      fire('event:officer_passing', beatNow());
    }),
    // The capsule rule: an alert (a guard or a cat committing to the rat, a raw `detected`) while she carries it.
    host.bus.on('mission:event', (e) => {
      const data = (e.data ?? {}) as { source?: string; by?: string };
      if (e.type !== 'detected' || data.source === 'mission' || !holding()) return;
      host.bus.emit('mission:event', { type: 'capsule_seen', data: { source: 'm04', by: data.by ?? null } });
    }),
  ];

  return {
    step(): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && (regionDirty || ready !== region)) {
        regionDirty = false;
        if (region === KITCHEN_ID) setupKitchen();
        else if (region === ARCADE_ID) setupArcade(feet);
        else if (ready !== null) teardown();
      }
      queue.step();
      // The marker: a capsule lying on the floor here (the deliver spot and the noren are the objectives' own).
      host.setMarker(lying && cur !== null && cur !== M04.pipe && !done(M04.drop) ? [lying[0], 0, lying[2]] : null);
      // Nudges for a player who waits a long time on the vending row beats.
      const here = now - enteredAt;
      const once = (key: string, trigger: string): void => {
        if (idleFired.has(key)) return;
        idleFired.add(key);
        fire(trigger, beatNow());
      };
      if ((cur === M04.row || cur === M04.drop) && here > 40 && !queue.busy) once('i40', 'idle:40');
      if ((cur === M04.row || cur === M04.drop) && here > 70 && !queue.busy && holding()) once('i70', 'idle:70');
    },
    // P2-164: the capsule and the officer come the moment their region loads: a connector trip builds and compiles them in
    // the background (the kitchen is reached through the den's pipe connector).
    arrivalFor: (region: string) => {
      const warm = (): { objects: import('three').Object3D[]; dispose(): void } => {
        const k = createCapsuleKit();
        return { objects: [k.spec([0, 0, 0], 0).mesh], dispose: () => k.dispose() };
      };
      if (region === KITCHEN_ID) return { warm };
      if (region === ARCADE_ID) return { actors: [BIKE_SPAWN], warm };
      return null;
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      teardown();
    },
  };
}
