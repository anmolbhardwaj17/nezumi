import m11Dialogue from '../../data/dialogue/M11.json';
import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { CAPSULE, createCapsuleKit, type CapsuleKit } from '../m04/capsule';
import { ARCADE_ID, BAGMAN_ID, BAGMAN_MUTTERS, MUTTER_GAP, BAGMAN_SPAWN, bagmanWatching, BEAT_OF, CAMERA_ID, CAMERA_SPAWN, COOLDOWN, CUSTOMER, CUSTOMER_ID, CUSTOMER_SPAWN, DROP, EV, KEEP, M11, PACHINKO_ID, STAFF_SPAWNS, UNDER_SIX } from './data';
import { outroFor } from '../outro';

/**
 * Dialogue the script composes from M11.json: the finale (the end lines; with "Under six minutes" first when the run is
 * under 6:00). The outro `M11_outro` (the objective `m11_end`) plays it.
 */
export const FINALE_ID = 'M11_end_final';

export function composeFinale(file: unknown, fast: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const lines = (id: string): DialogueDef['lines'] => defs.get(id)?.lines ?? [];
  return { id: FINALE_ID, lines: [...(fast ? lines('M11_fast') : []), ...lines('M11_end')] };
}

const IN_PARLOUR = [M11.rows, M11.duct, M11.crawl, M11.box, M11.exit] as const;
const ALL = [M11.doors, ...IN_PARLOUR] as const;

/**
 * P2-116: the objectives during which each M11.json dialogue may start. Reactions (the drop, the cigarette) play while the
 * next objective is already up (the drop finishes its objective at once). The camera lines may come on any parlour beat
 * (a player can look into the corridor early from the cable line or the staff door).
 */
export const M11_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M11_open: [M11.doors],
  M11_door: [M11.doors],
  M11_rows: [M11.rows],
  M11_balls: [M11.rows, M11.duct, M11.crawl],
  M11_box: [M11.rows, M11.duct, M11.crawl, M11.box],
  M11_duct: [M11.duct, M11.crawl, M11.box],
  M11_bagman: [M11.box],
  M11_cigbox: [M11.box],
  M11_dropped: [M11.exit],
  M11_cigarette: [M11.exit],
  M11_leave: [M11.exit],
  M11_fast: [M11.end],
  M11_end: [M11.end],
  [FINALE_ID]: [M11.end],
  M11_caught: [...ALL],
  M11_retry: [...ALL],
  M11_idle: [M11.rows, M11.duct],
  M11_cam: [...IN_PARLOUR],
  M11_cam_spotted: [...IN_PARLOUR],
  M11_cam_gnaw: [...IN_PARLOUR],
  M11_cam_off: [...IN_PARLOUR],
  M11_cam_passed: [...IN_PARLOUR],
};

/**
 * P2-116: M11's instruction lines: Ginko's "Now. Slip in behind the customer", "Stay near the machine rows", "Climb the
 * pipe and go in", "Drop it in" and the cigarette box's "when he looks away", "Back exit. Walk", the camera's "Time it".
 */
export const M11_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M11_040: [M11.doors],
  M11_050: [M11.rows],
  M11_100: [M11.duct],
  M11_130: [M11.box],
  M11_310: [M11.box],
  M11_160: [M11.exit],
  // (P5-075: not the crawl along the duct; its HUD step and hint carry it, and no line fits it.)
  M11_260: IN_PARLOUR.filter((o) => o !== M11.crawl),
};

/** The corridor camera's mission events (cctvCamera.ts), each a trigger of M11.json's camera lines. */
const CAMERA_EVENTS = new Set(['camera_seen_first', 'camera_spotted', 'camera_gnaw_start', 'camera_off', 'camera_passed']);
/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M11_040', 'M11_210', 'M11_240', 'M11_250', 'M11_260', 'M11_270', 'M11_280', 'M11_290', 'M11_300', 'M11_140', 'M11_150']);
/** Seconds of an objective without progress before Ginko's nudge. */
const IDLE_NUDGE = 35;
/** The staff's mutter while Haru is in the hall. */
const STAFF_MUTTER = { at: 25, id: 'M11_b01' } as const;

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * M11 director. Arcade: Haru at the Golden Dragon's doors with the capsule in the mouth; a customer comes along the shop
 * fronts every so often and walks in (the doors open for him and hold while he passes: `door_open` when they open for him).
 * Parlour: three staff on their aisles, the bagman counting at his desk, the CCTV camera over the staff corridor (spawned cut
 * after a restart once its cable was gnawed: it stays off for the run), the capsule back in the mouth after a checkpoint
 * restart until it is delivered. Ball box spills, the first loose ball under the paws and the first look at the cigarette box
 * are events for the dialogue. The drop: a Drop it in prompt at the cigarette box; pressed while the bagman counts with his
 * eyes on the cash, the capsule goes in (`capsule_delivered`, the objective); pressed while he looks up, it is the capsule
 * rule's catch (`capsule_seen`). The capsule rule also holds for every alert while the capsule is in the mouth, the camera's
 * included. A camera alert counts as a detection for the grade (a raw `detected`).
 */
export function createM11Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m11Dialogue);
  let fastNow = false;
  registerDialogue(outroFor('M11', composeFinale(m11Dialogue, false)));
  const triggers = triggersOf(m11Dialogue);
  const barkIds = new Set(((m11Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), FINALE_ID]);
  const leads = leadsNow(instructionDialogues(fileDefs, M11_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M11_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M11_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M11_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M11_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M11.doors ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M11_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  let capsuleKit: CapsuleKit | null = null;
  let capsuleOff: (() => void) | null = null;
  let carrying = false;
  // Arcade: the customer coming along now (his remover), and when the next one sets off.
  let customerOff: (() => void) | null = null;
  let nextCustomer = host.elapsed() + CUSTOMER.first;
  // Parlour: the drop asked for (the prompt was used; judged on the next step), the box seen, mutters said.
  let dropAsked = false;
  let nearBox = false;
  let ballRolled = false;
  let lastSeen = -Infinity;
  let roomSince: number | null = null;
  let lastMutter = -Infinity;
  const muttered = new Set<string>();
  let inBox: Object3D | null = null;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) queue.bark(id);
      else queue.say(id, beat);
    }
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const done = (id: string): boolean => host.done().includes(id);
  const holding = (): boolean => (host.carrying ? host.carrying() === CAPSULE.id : carrying);
  const event = (type: string, data?: Record<string, unknown>): void => {
    host.emit(type, data);
    fire(`event:${type}`, beatNow());
  };

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry);
  host.keep?.(KEEP.ran);

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    capsuleOff = null;
    customerOff = null;
    carrying = false;
    capsuleKit?.dispose();
    capsuleKit = null;
    inBox = null;
    ready = null;
  };

  /** The capsule straight into the mouth (the run starts with it; a checkpoint restart before the drop gives it back). */
  const giveCapsule = (feet: Vec3Tuple): void => {
    if (!capsuleKit || done(M11.box)) return;
    const spec = capsuleKit.spec(feet, 0);
    // The glint is the spec's own (each spec has one): only a capsule lying about shows it.
    capsuleKit.setLying(false);
    if (host.carryProp) {
      capsuleOff = host.carryProp(spec);
      removers.push(() => capsuleOff?.());
      carrying = true;
    } else {
      // A host that cannot put it in the mouth (script tests, the trigger audit): it lies at the rat's feet.
      removers.push(host.addProps([spec]));
      capsuleKit.setLying(true);
    }
  };

  const setupArcade = (feet: Vec3Tuple): void => {
    teardown();
    ready = ARCADE_ID;
    capsuleKit = createCapsuleKit();
    giveCapsule(feet);
  };

  /** The capsule standing in the open cigarette box among the cigarettes (after the drop). */
  const capsuleInBox = (): void => {
    if (!capsuleKit || inBox) return;
    const spec = capsuleKit.spec([DROP.pos[0], DROP.pos[1], DROP.pos[2]], 0);
    // In the pack it is no longer a thing lying about: no glint.
    capsuleKit.setLying(false);
    const m = spec.mesh;
    // Upright, its lower half in the pack: the red cap and the paper band show over the filters.
    m.rotation.set(0, 0.3, Math.PI / 2);
    m.position.set(DROP.pos[0] + 0.006, DROP.pos[1] + 0.07, DROP.pos[2] - 0.002);
    inBox = m;
    removers.push(host.addObject(m));
  };

  const setupParlour = (feet: Vec3Tuple): void => {
    teardown();
    ready = PACHINKO_ID;
    // The guards are not removed with the rest (as M09's): a catch ends the run from inside a guard's own step; the next
    // region load clears them with the whole guard system.
    host.spawnActors([...STAFF_SPAWNS, BAGMAN_SPAWN, { ...CAMERA_SPAWN, cut: host.kept?.(KEEP.camCut) === true }]);
    capsuleKit = createCapsuleKit();
    if (done(M11.box)) capsuleInBox();
    else giveCapsule(feet);
    removers.push(
      host.addInteractable({
        id: DROP.id,
        kind: 'generic',
        pos: DROP.pos,
        radius: DROP.radius,
        prompt: DROP.prompt,
        needsCarry: true,
        anyFacing: true,
        enabled: () => cur === M11.box && holding(),
        use: () => {
          dropAsked = true;
        },
      }),
    );
  };

  /** The Drop it in prompt was used: in it goes while his eyes are on the cash; seen with the capsule is a catch. */
  const judgeDrop = (): void => {
    dropAsked = false;
    if (cur !== M11.box || !holding()) return;
    const g = host.guards().find((x) => x.id === BAGMAN_ID) ?? null;
    if (bagmanWatching(g)) {
      host.emit(EV.bagmanSaw);
      host.bus.emit('mission:event', { type: 'capsule_seen', data: { source: 'm11', by: BAGMAN_ID } });
      return;
    }
    capsuleOff?.();
    capsuleOff = null;
    carrying = false;
    capsuleInBox();
    host.bus.emit('sfx:play', { id: 'sfx_capsule_drop', pos: DROP.pos });
    progressAt = host.elapsed();
    host.complete(M11.box);
    event(EV.delivered);
    event(EV.cigarette);
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M11.doors:
        if (host.fresh) fire('start', beat);
        break;
      case M11.rows:
        fire('beat:2', beat);
        break;
      case M11.duct:
        fire('beat:3', beat);
        break;
      case M11.box:
        fire('beat:4', beat);
        break;
      case M11.exit:
        fire('beat:5', beat);
        break;
      case M11.end:
        // The outro (M11_outro) plays the composed finale (with the fast line when under 6:00).
        queue.yieldStage(); // P7-190: the outro step: nothing more from our queue (the line on screen finishes)
        if (fastNow) host.emit(EV.fast, { sec: host.elapsed() });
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
        return;
      }
      const data = (e.data ?? {}) as { source?: string; by?: string };
      if (data.source === 'mission') return;
      // The camera's own events (cctvCamera.ts) are the camera lines' triggers.
      if (CAMERA_EVENTS.has(e.type) && ready === PACHINKO_ID) fire(`event:${e.type}`, beatNow());
      // A camera alert is a detection for the grade (the camera itself raises no `detected`).
      if (e.type === 'camera_spotted') {
        host.bus.emit('mission:event', { type: 'detected', data: { source: 'm11_camera', by: data.by ?? CAMERA_ID } });
        return;
      }
      if (e.type === 'camera_off') {
        host.keep?.(KEEP.camCut);
        return;
      }
      if (e.type !== 'detected') return;
      // The capsule rule (the M04 rule): an alert while the mouth holds the capsule.
      if (holding()) {
        host.bus.emit('mission:event', { type: 'capsule_seen', data: { source: 'm11', by: data.by ?? null } });
        return;
      }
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
    // The doors open for the customer: Ginko's "Now".
    host.bus.on('world:door', (e) => {
      if (e.open && e.by === 'human' && cur === M11.doors && ready === ARCADE_ID) event(EV.doorOpen);
    }),
    // A ball box tipped or fell: the staff come to sweep (P3-009), Haru's "Oops", the staff's shout.
    host.bus.on('world:balls', (e) => {
      if (e.phase === 'spill' && ready === PACHINKO_ID) event(EV.boxKnocked, { box: e.id, how: e.how });
    }),
    // The first loose ball under the paws (the paw kick's own small noise).
    host.bus.on('noise:emit', (e) => {
      if (ballRolled || ready !== PACHINKO_ID || e.source !== 'balls') return;
      ballRolled = true;
      event(EV.ballRolling);
    }),
  ];

  /** The customer comes along, walks in through the doors and goes on into the hall; the next one some seconds later. */
  const stepCustomer = (): void => {
    const now = host.elapsed();
    const g = host.guards().find((x) => x.id === CUSTOMER_ID) ?? null;
    if (customerOff && !g) customerOff = null;
    if (!customerOff) {
      if (cur === M11.doors && now >= nextCustomer) {
        const off = host.spawnActors([CUSTOMER_SPAWN]);
        customerOff = off;
        removers.push(() => {
          if (customerOff === off) customerOff = null;
          off();
        });
      }
      return;
    }
    const inner = host.anchor('m11_cust_in');
    if (g && inner && flat(g.pos, inner) <= CUSTOMER.arrive) {
      customerOff();
      customerOff = null;
      nextCustomer = now + CUSTOMER.gap;
    }
  };

  /** By the cigarette box (the first time), the bagman's mutters while Haru is in his room. */
  const stepRoom = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!nearBox && cur === M11.box && flat(feet, DROP.pos) <= DROP.near && Math.abs(feet[1] - DROP.pos[1]) < 1.2) {
      nearBox = true;
      event(EV.cigNear);
    }
    // His mutters while Haru is in his room with the job still to do (on the floor, the cabinet or the desk, not up in the
    // duct), one at a time with a gap between.
    const inRoom = feet[0] > 15.8 && feet[2] > 6.0 && feet[1] < 2.0;
    if (!inRoom || cur !== M11.box) return;
    roomSince ??= now;
    for (const m of BAGMAN_MUTTERS) {
      if (muttered.has(m.id) || now - roomSince < m.at || now - lastMutter < MUTTER_GAP || queue.busy) continue;
      muttered.add(m.id);
      lastMutter = now;
      queue.bark(m.id);
      break;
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
        if (region === ARCADE_ID) setupArcade(feet);
        else if (region === PACHINKO_ID) setupParlour(feet);
        else if (ready !== null) teardown();
      }
      if (ready === ARCADE_ID) stepCustomer();
      if (ready === PACHINKO_ID && feet) stepRoom(feet);
      if (dropAsked) judgeDrop();
      // The finale knows whether the run is under 6:00 by the time Haru walks out.
      if (cur === M11.exit) {
        const fast = now < UNDER_SIX.seconds;
        if (fast !== fastNow) {
          fastNow = fast;
          registerDialogue(outroFor('M11', composeFinale(m11Dialogue, fast)));
        }
      }
      queue.step();
      if (cur && (cur === M11.rows || cur === M11.duct) && now - progressAt > IDLE_NUDGE && !queue.busy && !idleFired.has(cur)) {
        idleFired.add(cur);
        fire(`idle:${IDLE_NUDGE}`, beatNow());
      }
      if (cur === M11.rows && ready === PACHINKO_ID && now - enteredAt > STAFF_MUTTER.at && !muttered.has(STAFF_MUTTER.id) && !queue.busy) {
        muttered.add(STAFF_MUTTER.id);
        queue.bark(STAFF_MUTTER.id);
      }
    },
    // P2-164: the staff, the bagman and the camera come the moment the parlour loads, the capsule with each region.
    arrivalFor: (region: string) => {
      const warm = (): { objects: Object3D[]; dispose(): void } => {
        const k = createCapsuleKit();
        return { objects: [k.spec([0, 0, 0], 0).mesh], dispose: () => k.dispose() };
      };
      if (region === PACHINKO_ID) return { actors: [...STAFF_SPAWNS, BAGMAN_SPAWN], warm };
      if (region === ARCADE_ID) return { warm };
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
