import * as THREE from 'three';
import m26Dialogue from '../../data/dialogue/M26.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import type { Interactable } from '../../systems/interact';
import type { PropSpec } from '../../systems/props';
import { L12_X, LOCKERS, PAGE } from '../../world/regions/sento/layout';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  BATH_FRONT_Z,
  BEAT_OF,
  CODE_KEY,
  EV,
  FEET_NEAR,
  HOT_NEAR,
  IDLE,
  inHall,
  inLocker12,
  KEEP,
  LEAVE_AFTER,
  LEAVE_PROGRESS,
  M26,
  MORI_AT_RADIUS,
  MORI_ID,
  MORI_LOCKER_AT,
  MORI_LOCKER_YAW,
  MOVED,
  onDuckboard,
  OPEN_AFTER,
  OPEN_SECONDS,
  outOfLocker12,
  PAGE_FREE_AT,
  PAGE_GNAW,
  PAGE_ITEM,
  PAGE_PROP,
  PAGE_TAKE,
  PAGE_TAKE_RADIUS,
  PAGE_WHOLE,
  queueBeat,
  SENTO_ID,
  SLEEPER_NEAR,
  SLEEPERS,
  SLIDE_HEAD,
  SNORE_GAP,
  STAND_AFTER,
  TEAR_WARN,
} from './data';
import { outroFor } from '../outro';

/**
 * The end talk at the drain (the talk objective `m26_end` plays it): Haru's "Page in teeth. Drain under my tail.", with the
 * page whole Ginko's "Not one tear. Mori will never know." (`M26_optional_done`), then Ginko's "We may rob it" and Haru's
 * "Rob the police? I love it."
 */
export const FINALE_ID = 'M26_end_final';

export function composeFinale(file: unknown, whole: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M26_end')?.lines ?? [];
  const bonus = whole ? (defs.get('M26_optional_done')?.lines ?? []) : [];
  return { id: FINALE_ID, lines: [...end.slice(0, 1), ...bonus, ...end.slice(1)] };
}

const PLAY = [M26.lockers, M26.slit, M26.page, M26.out, M26.drain] as const;

/**
 * P2-116: the objectives during which each M26.json dialogue may start. The opening on the way to the lockers; the sleepers,
 * the feet, the steam and the wet tiles wherever they are met (the bath hall is the escape's, the bench is on the way in);
 * the slit, the box and the gnaw at their objectives; Mori's warning from the gnaw to the escape; the page as it is taken
 * (its lines run into the escape); the drain on the drain; the end talk on the end.
 */
export const M26_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M26_open: [M26.lockers],
  M26_steam: [...PLAY],
  M26_tiles: [...PLAY],
  M26_feet: [...PLAY],
  M26_sleepers: [...PLAY],
  M26_stir: [...PLAY],
  M26_locker: [M26.slit],
  M26_inside: [M26.slit, M26.page],
  M26_gnaw: [M26.page],
  M26_tear_warning: [M26.page],
  M26_mori_leaving: [M26.page, M26.out, M26.drain],
  M26_page: [M26.page, M26.out, M26.drain],
  M26_drain: [M26.drain],
  M26_end: [M26.end],
  M26_caught: [...PLAY],
  M26_retry: [...PLAY],
  M26_idle: [...PLAY],
  M26_optional: [M26.page],
  M26_optional_done: [M26.end],
  [FINALE_ID]: [M26.end],
};

/**
 * P2-116: M26's instruction lines: Ginko's slit ("Locker twelve. The ventilation slit.") as the slit objective starts and her
 * slow gnaw ("Gnaw slowly. Watch the tear meter.") as the gnaw starts. Her drain line is flavour (P2-129: Haru's reading of
 * the page runs into the escape's start, so it cannot play within 3 s of it); the HUD carries that instruction.
 */
export const M26_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M26_080: [M26.slit],
  M26_110: [M26.page],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M26_040', 'M26_050', 'M26_060', 'M26_070', 'M26_075', 'M26_078', 'M26_100', 'M26_120', 'M26_130', 'M26_140', 'M26_150', 'M26_200', 'M26_210', 'M26_230']);

/** Lines at most this often (s): the tear warning, the stir, Ginko's "Seen.", a human's feet. */
const TEAR_GAP = 8;
const STIR_GAP = 20;
const DETECTED_GAP = 15;
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/** The page in the mouth: a folded sheet, held by its edge across the incisors. */
function pagePropSpec(at: Vec3Tuple, geos: THREE.BufferGeometry[], mats: THREE.Material[]): PropSpec {
  const geo = new THREE.BoxGeometry(PAGE_PROP.w, PAGE_PROP.h, PAGE_PROP.d);
  // Pencil lines on its top face.
  const ink = new THREE.BoxGeometry(PAGE_PROP.w * 0.7, 0.0004, 0.0016);
  ink.translate(-0.003, PAGE_PROP.h / 2 + 0.0002, -0.004);
  const ink2 = new THREE.BoxGeometry(PAGE_PROP.w * 0.5, 0.0004, 0.0016);
  ink2.translate(0.006, PAGE_PROP.h / 2 + 0.0002, 0.006);
  const paper = new THREE.MeshStandardMaterial({ color: 0xe4dac0, roughness: 0.95, emissive: 0x2a2416, emissiveIntensity: 0.5 });
  const pencil = new THREE.MeshStandardMaterial({ color: 0x4a443c, roughness: 0.9 });
  geos.push(geo, ink, ink2);
  mats.push(paper, pencil);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, paper), new THREE.Mesh(ink, pencil), new THREE.Mesh(ink2, pencil));
  for (const c of g.children) c.castShadow = true;
  return {
    id: PAGE_ITEM,
    shape: 'box',
    half: [PAGE_PROP.w / 2, PAGE_PROP.h / 2, PAGE_PROP.d / 2],
    pos: [at[0], at[1] + PAGE_PROP.h / 2 + 0.001, at[2]],
    yaw: 0,
    mass: 0.005,
    mesh: g,
    noisy: false,
    // Its back edge between the incisors, the sheet flat out in front of the snout, tipped a little down.
    carry: { itemId: 'page', prompt: 'Take the page', mouthPos: [0, -0.003, PAGE_PROP.d / 2 - 0.002], mouthRot: [0.2, 0, 0] },
  };
}

/**
 * M26 director (P4-030). The sento at night, clear: the attendant scrubbing her lanes, a bather dozing on the changing room
 * bench and one in the bath (the first sleepers: their wake meters, the snores), Mori at his west wall station in the bath
 * hall. Locker 12's slit is the way into his locker; the page of his notebook comes out only by slow gnaw (the region's
 * delicate gnawable `mori_page`), the evidence room code written on it (the save's secret, drawn once). When the page is half
 * out (or the rat has been in the box a while) Mori gets up for his locker with a warning: the window to get out first. At
 * his locker he opens it: a rat still in the box is found (caught). Taken, the page is in the teeth all the way down the drain
 * channel. Lines on the sleepers, the feet, the steam and the wet tiles, the box, the tear meter, Mori, the page; nudges and
 * the humans' barks when Haru stands about.
 */
export function createM26Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m26Dialogue);
  const triggers = triggersOf(m26Dialogue);
  const barkIds = new Set(((m26Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds, FINALE_ID]);
  let torn = host.kept?.(KEEP.torn) === true;
  registerDialogue(outroFor('M26', composeFinale(m26Dialogue, !torn)));
  const code = host.secretCode?.(CODE_KEY) ?? null;
  const leads = leadsNow(instructionDialogues(fileDefs, M26_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M26_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M26_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M26_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M26_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M26.lockers ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M26_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<number>();
  let regionDirty = true;
  let ready = false;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  const done = (id: string): boolean => host.done().includes(id);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  /** When the rat got into locker 12's box (this load), Mori's leaving (warned, up off his stool), his time at the locker. */
  let insideAt: number | null = null;
  let warnedAt: number | null = null;
  let walking = false;
  let atLockerAt: number | null = null;
  let opened = false;
  let openEnd: number | null = null;
  let pageFree = false;
  let taken = host.kept?.(KEEP.taken) === true;
  let lastTear = -Infinity;
  let lastStir = -Infinity;
  let lastSnore = -Infinity;
  let lastDetected = -Infinity;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) queue.bark(id);
      else queue.say(id, beat);
    }
  };
  const beatNow = (): number => queueBeat(cur);
  const event = (type: string, data?: Record<string, unknown>, beat = beatNow()): void => {
    host.emit(type, data);
    fire(`event:${type}`, beat);
  };
  /** Once per run of this script. */
  const once = (type: string, data?: Record<string, unknown>, beat = beatNow()): void => {
    if (said.has(type)) return;
    said.add(type);
    event(type, data, beat);
  };

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry);
  host.keep?.(KEEP.ran);

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    ready = false;
    insideAt = null;
    warnedAt = null;
    walking = false;
    atLockerAt = null;
    opened = false;
    openEnd = null;
    pageFree = false;
    host.setMarker(null);
  };

  /** The page in the teeth (taken now, or again after a restart: a carry does not survive a load). */
  const carryPage = (): void => {
    const feet = host.feet() ?? PAGE_FREE_AT;
    const spec = pagePropSpec(feet, geos, mats);
    removers.push(host.carryProp ? host.carryProp(spec) : host.addProps([spec]));
  };

  /** The loose page's Take prompt (whole or torn, it lies on the box's floor by the door). */
  const offerPage = (): void => {
    if (pageFree) return;
    pageFree = true;
    const take: Interactable = {
      id: PAGE_TAKE,
      kind: 'generic',
      pos: [...PAGE_FREE_AT],
      radius: PAGE_TAKE_RADIUS,
      prompt: 'Take the page',
      needsFreeMouth: true,
      enabled: () => host.current() === M26.page && !taken,
      use: () => {
        if (host.current() !== M26.page || taken) return;
        taken = true;
        host.keep?.(KEEP.taken);
        host.stageRegion?.({ page: { state: 'taken' } });
        carryPage();
        progressAt = host.elapsed();
        host.complete(M26.page);
        // Haru reads it ("A big S, circled twice. And four numbers."), Ginko's "Keep the page. Now run." into the escape.
        said.add(EV.pageTaken);
        host.emit(EV.pageTaken, { code, torn });
        fire(`event:${EV.pageTaken}`, queueBeat(M26.drain));
      },
    };
    removers.push(host.addInteractable(take));
  };

  /** Mori gets up for his locker: the warning now (his "Sate, agaru ka.", Ginko's "He is coming for his locker"), up in a moment. */
  const moriLeaves = (why: string): void => {
    if (warnedAt !== null) return;
    warnedAt = host.elapsed();
    host.emit(EV.moriLeaving, { why });
    queue.clear();
    fire(`event:${EV.moriLeaving}`, queueBeat(M26.out));
  };

  /** The sento: the code on the page; after the page (a restart), the page gone from the box, in the teeth, Mori up again. */
  const setup = (): void => {
    teardown();
    ready = true;
    // A start from cp_page (no kept facts yet): the page objective done means it is in the teeth.
    if (done(M26.page)) taken = true;
    host.stageRegion?.({ page: { ...(code ? { code } : {}), state: taken || done(M26.page) ? 'taken' : 'whole' } });
    // A restart after the page: it is in the teeth again and Mori gets up for his locker again (the same warning).
    if (done(M26.page) && !done(M26.drain)) {
      carryPage();
      moriLeaves('restart');
    }
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M26.lockers:
        // Ginko's opening (beat 1's way in: the sleepers and the feet are their own events); its beat is the slit's, so a quick
        // rat still hears it out.
        if (host.fresh) fire('start', queueBeat(M26.slit));
        fire(`beat:${BEAT_OF[id] ?? 1}`, beat);
        break;
      case M26.slit:
        // Locker twelve's slit (beat 2).
        fire(`beat:${BEAT_OF[id] ?? 2}`, beat);
        break;
      case M26.page:
        // The slow gnaw (beat 3), then Ginko's bonus.
        fire(`beat:${BEAT_OF[id] ?? 3}`, beat);
        once(EV.optionalGoal, undefined, beat);
        break;
      case M26.drain:
        // Out of the box: the drain channel (beat 4).
        fire(`beat:${BEAT_OF[id] ?? 4}`, beat);
        break;
      case M26.end:
        // The outro (M26_outro) plays the composed end talk; the page whole marks the optional (a raw event for the def's
        // onEvent: the runtime's own `mission` events never reach it).
        queue.yieldStage(); // P7-180: the outro step: nothing more from our queue (the line on screen finishes)
        if (!torn && taken) {
          host.bus.emit('mission:event', { type: PAGE_WHOLE.id, data: { source: 'm26' } });
          host.emit(EV.optionalDone);
        }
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
      if (e.type !== 'detected' || data.source === 'mission') return;
      const now = host.elapsed();
      if (now - lastDetected < DETECTED_GAP) return;
      lastDetected = now;
      fire('event:detected', beatNow());
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('gnaw:progress', (e) => {
      if (e.id !== PAGE_GNAW) return;
      progressAt = host.elapsed();
      const now = host.elapsed();
      if ((e.tear ?? 0) >= TEAR_WARN && now - lastTear >= TEAR_GAP && cur === M26.page) {
        lastTear = now;
        event(EV.tooFast, { tear: e.tear });
      }
      if (e.progress >= LEAVE_PROGRESS) moriLeaves('half');
    }),
    host.bus.on('gnaw:torn', (e) => {
      if (e.id !== PAGE_GNAW || torn) return;
      torn = true;
      host.keep?.(KEEP.torn);
      registerDialogue(outroFor('M26', composeFinale(m26Dialogue, false)));
      host.emit(EV.torn, { progress: e.progress });
    }),
    host.bus.on('gnaw:done', (e) => {
      if (e.id !== PAGE_GNAW) return;
      if (e.torn === true && !torn) {
        torn = true;
        host.keep?.(KEEP.torn);
        registerDialogue(outroFor('M26', composeFinale(m26Dialogue, false)));
      }
      // The page whole is the optional (marked now; the end talk marks it again).
      if (!torn) host.bus.emit('mission:event', { type: PAGE_WHOLE.id, data: { source: 'm26' } });
      moriLeaves('page');
      offerPage();
    }),
    host.bus.on('ai:sleeper', (e) => {
      if (!(SLEEPERS as readonly string[]).includes(e.id)) return;
      const now = host.elapsed();
      if (e.phase === 'stir' && now - lastStir >= STIR_GAP) {
        lastStir = now;
        event(EV.stirring, { id: e.id, wake: e.wake });
      } else if (e.phase === 'wake') event(EV.waking, { id: e.id, by: e.by ?? null });
    }),
  ];

  /** Where the rat last moved from: half a metre away from it is progress (the nudges are for a rat standing about). */
  let movedFrom: Vec3Tuple | null = null;
  const stepSento = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!movedFrom || flat(feet, movedFrom) > MOVED || Math.abs(feet[1] - movedFrom[1]) > MOVED) {
      movedFrom = [...feet];
      progressAt = now;
    }
    const guards = host.guards();
    const floor = feet[1] < 0.1 && feet[1] > -0.3;
    // The bathers' feet: a walking human close to the rat on the floor.
    if (floor && !said.has(EV.feet)) {
      for (const g of guards) if (!g.sleep && !g.seated && g.legs !== 'idle' && flat(g.pos, feet) < FEET_NEAR) once(EV.feet, { id: g.id });
    }
    // The first sleepers: a dozing bather close by; his snores now and then.
    for (const g of guards) {
      if (!g.sleep) continue;
      const d = flat(g.pos, feet);
      if (d < SLEEPER_NEAR) once(EV.sleeping, { id: g.id });
      if (g.sleep.snoring && d < 1.6 && now - lastSnore >= SNORE_GAP) {
        lastSnore = now;
        event(EV.snore, { id: g.id });
      }
    }
    // The bath hall: the steam, the wet tiles, the hot bath.
    if (inHall(feet)) {
      once(EV.steam);
      if (!onDuckboard(feet) && floor) once(EV.wetTiles);
      if (feet[2] > BATH_FRONT_Z - HOT_NEAR) once(EV.hot);
    }
    // Into locker 12's box through the slit.
    if (inLocker12(feet)) {
      if (insideAt === null) insideAt = now;
      if (cur === M26.slit) {
        host.complete(M26.slit);
        once(EV.inside, undefined, queueBeat(M26.page));
      }
    }
    // Mori leaves the bath a while after the rat got in, even with no gnawing (the warning comes first).
    if (insideAt !== null && warnedAt === null && now - insideAt >= LEAVE_AFTER && !done(M26.drain)) moriLeaves('time');
    // Up off his stool and on his way to his locker.
    if (warnedAt !== null && !walking && now - warnedAt >= STAND_AFTER) {
      walking = true;
      host.seatGuard?.(MORI_ID, null);
      host.routeGuard?.(MORI_ID, [{ pos: [...MORI_LOCKER_AT], wait: 600, yaw: MORI_LOCKER_YAW, look: false }]);
    }
    // At his locker: he opens it. A rat still in the box is found.
    if (walking && !opened) {
      const m = guards.find((g) => g.id === MORI_ID);
      const there = !!m && flat(m.pos, MORI_LOCKER_AT) < MORI_AT_RADIUS && (m.state === 'patrol' || m.state === 'idle');
      if (!there) atLockerAt = null;
      else {
        atLockerAt ??= now;
        if (now - atLockerAt >= OPEN_AFTER) {
          opened = true;
          host.bus.emit('sfx:play', { id: 'sfx_wood_locker_open', pos: [MORI_LOCKER_AT[0], 0.5, LOCKERS.z1] });
          if (inLocker12(feet)) {
            host.emit(EV.moriAtLocker, { found: true });
            host.bus.emit('mission:event', { type: 'caught', data: { source: 'm26', by: MORI_ID } });
            return;
          }
          // Down on one knee at the bottom row, a hand to his locker's door.
          host.actGuard?.(MORI_ID, { state: 'kneel', amount: 1, target: { z: 0.5, y: 0.3 }, yaw: MORI_LOCKER_YAW });
          openEnd = now + OPEN_SECONDS;
          if (taken) once(EV.moriAtLocker, { found: false });
        }
      }
    }
    if (openEnd !== null && now >= openEnd) {
      openEnd = null;
      host.actGuard?.(MORI_ID, null);
    }
    // Out of the box again.
    if (cur === M26.out && outOfLocker12(feet)) host.complete(M26.out);
    // The marker: the slit, the page, the channel's head while above the sump.
    if (cur === M26.slit) host.setMarker([L12_X, 0.05, LOCKERS.z1 + 0.02]);
    else if (cur === M26.page) host.setMarker(pageFree ? [PAGE_FREE_AT[0], PAGE_FREE_AT[1] + 0.02, PAGE_FREE_AT[2]] : [PAGE.pos[0], PAGE.pos[1] + 0.02, PAGE.pos[2]]);
    else if (cur === M26.drain && feet[1] > -0.3) host.setMarker([SLIDE_HEAD[0], 0.05, SLIDE_HEAD[2]]);
    else host.setMarker(null);
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && (regionDirty || (region === SENTO_ID) !== ready)) {
        regionDirty = false;
        if (region === SENTO_ID) setup();
        else teardown();
      }
      if (feet && ready) stepSento(feet);
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy) {
        for (const s of IDLE) {
          if (now - progressAt > s && !idleFired.has(s)) {
            idleFired.add(s);
            fire(`idle:${s}`, beatNow());
            break;
          }
        }
      }
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      teardown();
      for (const g of geos.splice(0)) g.dispose();
      for (const m of mats.splice(0)) m.dispose();
    },
  };
}
