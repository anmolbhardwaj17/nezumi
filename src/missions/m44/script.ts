import m44Dialogue from '../../data/dialogue/M44.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import { RELEASE_BEAT } from '../../systems/gnawSets';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  ALL_OUT,
  ARRIVE_ON,
  BEAT_OF,
  BELT_END_Z,
  CONNECTOR_ID,
  COOLDOWN,
  DOBU_SPEAKS,
  EV,
  FACILITY_ID,
  FLOOR_RADIUS,
  FLOOR_SPREAD,
  FUSE_BITE,
  FUSE_MEN,
  FUSE_TIME,
  HARBOR_ID,
  IDLE_AFTER,
  LINE,
  lineTogether,
  lostKey,
  M44,
  NORTH_AT,
  NORTH_NEAR,
  RAN_KEY,
  SCENE_RATS,
  STAFF,
  STAFF_SPEAKS,
  TRAP_BITE,
  TRAP_RAT,
  TRAP_TIME,
} from './data';
import { buildFuseBox, buildGully, buildTrap, trapColliders, type FuseView, type TrapView } from './props';

/** The talk at the last cage: "you freed us", then the blue boat. */
export const FREED_ID = 'M44_freed';

export function composeFreed(file: unknown): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const lines = (id: string) => defs.get(id)?.lines ?? [];
  return { id: FREED_ID, lines: [...lines('M44_prisoners'), ...lines('M44_blue_boat')] };
}

/** The steps with the eight in the world and a rat near Haru, the steps of the facility, every step Haru plays. */
const WITH_LINE = [M44.gather, M44.belt, M44.dock, M44.culvert, M44.floor] as const;
const FACILITY_PLAY = [M44.wires, M44.valve, M44.north, M44.lock, M44.fuse, M44.gather, M44.belt, M44.dock] as const;
const PLAY = [...FACILITY_PLAY, M44.culvert, M44.floor] as const;

/** P2-116: the objectives during which each M44.json dialogue may start. */
export const M44_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M44_open: [M44.wires],
  M44_wire: [M44.wires, M44.valve],
  M44_cages: [M44.wires, M44.valve],
  M44_sprinkler: [M44.valve],
  M44_sprinkler_on: [M44.valve, M44.north],
  [FREED_ID]: [M44.talk],
  M44_dock: [M44.fuse],
  M44_escort: [M44.gather],
  M44_conveyor: [M44.belt, M44.dock],
  M44_grabbed: [...WITH_LINE],
  M44_low: [...WITH_LINE],
  M44_harbor: [M44.culvert, M44.floor],
  M44_end: [M44.empty],
  M44_caught: PLAY,
  M44_retry: PLAY,
  M44_idle: [...WITH_LINE],
  M44_optional: [M44.gather, M44.belt],
  M44_optional_done: [M44.floor],
};

/** P6-051: what "Seen!" may cut mid line: the running talk on the way, never the talk at the cage. */
export const M44_STALE = ['M44_open', 'M44_wire', 'M44_cages', 'M44_sprinkler', 'M44_sprinkler_on', 'M44_dock', 'M44_escort', 'M44_conveyor', 'M44_retry', 'M44_idle', 'M44_optional'] as const;

/** Instruction lines (P2-129): none. Each step's HUD text and hint carry what to do; Ginko's lines colour them when the stage is free. */
export const M44_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {};

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const NEST_IDS = Array.from({ length: LINE.total }, (_, i) => `prisoner_${i + 1}`);
/** Each bark of the file and who says it. */
const BARK_SPEAKER: Readonly<Record<string, string>> = Object.fromEntries(((m44Dialogue as unknown as { barks: Array<{ id: string; speaker: string }> }).barks ?? []).map((b) => [b.id, b.speaker]));

/**
 * M44 director (P6-022). Facility: Tetsu's body is gone from his cage all run; the office's feed shows his trolley rolling out at the
 * start. The wires open the cages (`cages:open`, bus); the wheel brings the rain and sends the staff out (`sprinklers_on`, the two
 * nearest the dock take the posts). The caged props hand over to the line at that moment, with Haru at the wheel, out of the room:
 * seven rats at the north aisle's anchors (`nest`: no guard sees them until a squeak calls them) and the eighth in the field trap,
 * freed by a rescue gnaw. Haru goes ahead (routes C or D, or the belt), bites the hall's cable: the two men walk to the box and stay, their
 * backs to the belt and the door. Then the squeak, the escort route, the dock's lip, the culvert, the yard, the warehouse floor. The
 * line is spawned anew at each end of the connector, behind Haru and past the camera. The fifth grab fails the run.
 */
export function createM44Script(host: MissionScriptHost): MissionScript {
  const triggers = triggersOf(m44Dialogue);
  const fileDefs = defsFromFile(m44Dialogue);
  const known = new Set(fileDefs.map((d) => d.id));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M44_LINE_OBJECTIVES, () => host.current()));
  registerDialogue(composeFreed(m44Dialogue));

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let regionDirty = true;
  /** The region the script last set up, and the staging that belongs to a load. */
  let ready: string | null = null;
  const once = new Set<string>();
  const last: Record<string, number> = {};
  const removers: Array<() => void> = [];
  const lost = new Set<string>(NEST_IDS.filter((id) => host.kept?.(lostKey(id))));
  let lineUp = false;
  let removeLine: (() => void) | null = null;
  let trap: TrapView | null = null;
  let fuse: FuseView | null = null;
  let trapDoneAt: number | null = null;
  /** The men on the dock's posts (`facility:staff`). */
  const posted = new Set<string>();
  /** The line waits to come out behind Haru: where he arrived. */
  let arrive: { at: Vec3Tuple; region: string } | null = null;
  let failed = false;
  let floorAt: number | null = null;
  let stillFrom: { at: Vec3Tuple | null; t: number } = { at: null, t: host.elapsed() };

  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  /** A Dobu-kai rat's lines: only while the line is close behind (no rat is drawn further than this). */
  const dobuClose = (): boolean => {
    const c = host.prisoners?.();
    return !!c && c.line > 0 && c.spread < DOBU_SPEAKS;
  };
  /** A bark only with its speaker near: a man, or the line. */
  const barkNear = (speaker: string): boolean => {
    if (speaker === 'dobu_grunt') return dobuClose();
    const feet = host.feet();
    return !!feet && host.guards().some((g) => g.archetype === 'kujo_staff' && flat(g.pos, feet) < STAFF_SPEAKS);
  };
  const left = (): number => LINE.total - lost.size;
  const done = (id: string): boolean => host.done().includes(id);
  const fire = (trigger: string, beat = beatNow()): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (BARK_SPEAKER[id]) {
        if (barkNear(BARK_SPEAKER[id])) queue.bark(id);
      } else queue.say(id, beat);
    }
  };
  /** Raises an `event:` trigger of the file (a raw mission event too, for the verify log) and says its lines. */
  const event = (type: string, data?: Record<string, unknown>, beat = beatNow()): void => {
    host.emit(type, data);
    fire(`event:${type}`, beat);
  };
  const eventOnce = (type: string, data?: Record<string, unknown>, beat = beatNow()): boolean => {
    if (once.has(type)) return false;
    once.add(type);
    event(type, data, beat);
    return true;
  };
  const quiet = (): boolean => !queue.busy && !host.dialogue.active;
  const cooled = (key: string, gap: number): boolean => {
    const now = host.elapsed();
    if (now - (last[key] ?? -Infinity) < gap) return false;
    last[key] = now;
    return true;
  };

  /** Places in the north aisle: seven on the region's anchors, the eighth in the trap (`caged`), the lost out. */
  const nests = (): Array<{ id: string; nest: Vec3Tuple; yaw: number; look: number; caged?: boolean }> => {
    const out: Array<{ id: string; nest: Vec3Tuple; yaw: number; look: number; caged?: boolean }> = [];
    NEST_IDS.forEach((id, i) => {
      if (lost.has(id)) return;
      if (id === TRAP_RAT) {
        const trapped = !done(M44.lock);
        out.push({ id, nest: trapped ? [TRAP_BITE[0] - 0.2, 0.008, TRAP_BITE[2] - 0.17] : [TRAP_BITE[0], 0, TRAP_BITE[2] + 0.18], yaw: trapped ? 1.45 : 0.6, look: i, ...(trapped ? { caged: true } : {}) });
        return;
      }
      const a = host.anchor(id);
      if (a) out.push({ id, nest: a, yaw: 2.2 + i * 0.5, look: i });
    });
    return out;
  };

  const spawnAisle = (): void => {
    if (lineUp || !host.spawnPrisoners) return;
    lineUp = true;
    removeLine = host.spawnPrisoners({ pups: nests() });
  };

  /** The line behind Haru, along a straight way from `from` toward `to`: two files, a row every 0.27 m, the first row furthest on. */
  const spawnBehind = (from: Vec3Tuple, to: Vec3Tuple): void => {
    if (!host.spawnPrisoners) return;
    const came = NEST_IDS.map((id, i) => ({ id, i })).filter((p) => !lost.has(p.id));
    const d = flat(from, to) || 1;
    const ux = (to[0] - from[0]) / d;
    const uz = (to[2] - from[2]) / d;
    const yaw = Math.atan2(ux, uz);
    const rows = Math.ceil(came.length / 2);
    const pups = came.map((p, k) => {
      const back = (rows - 1 - Math.floor(k / 2)) * 0.27 + 0.1;
      const side = (k % 2 === 0 ? -1 : 1) * 0.09;
      const nest: Vec3Tuple = [from[0] + ux * back + uz * side, from[1], from[2] + uz * back - ux * side];
      return { id: p.id, nest, yaw, look: p.i };
    });
    removeLine?.();
    removeLine = host.spawnPrisoners({ follow: true, pups });
    lineUp = true;
  };

  /** The rats round Haru for the empty cage's scene: authored spots, so all of them share the frame on any run. */
  const spawnScene = (): void => {
    if (!host.spawnPrisoners) return;
    const came = NEST_IDS.map((id, i) => ({ id, i })).filter((p) => !lost.has(p.id));
    removeLine?.();
    removeLine = host.spawnPrisoners({ pups: came.map((p, k) => ({ id: p.id, nest: [SCENE_RATS[k]?.[0] ?? 11, 0, SCENE_RATS[k]?.[1] ?? 9.5] as Vec3Tuple, yaw: Math.PI / 2 + (k % 3) * 0.12 - 0.12, look: p.i })) });
    lineUp = true;
  };

  /** The two men go to the bitten box and stay, their faces to the wall. */
  const callMenOff = (): void => {
    const men = [...posted];
    men.forEach((id, i) => {
      const m = FUSE_MEN[i % FUSE_MEN.length];
      if (m) host.routeGuard?.(id, [{ pos: [...m.pos], wait: 1e5, look: false, yaw: m.yaw }]);
    });
    host.emit(EV.menCalled, { men });
  };

  const clearProps = (): void => {
    for (const off of removers.splice(0)) off();
    trap = null;
    fuse = null;
  };

  const setupFacility = (): void => {
    clearProps();
    host.spawnActors(STAFF);
    // Tetsu is gone from the first frame: his cage is empty all run. The trolley on the office's feed plays on a fresh start.
    host.stageRegion?.({ kujo: { tetsu: false, ...(host.fresh ? { rollOut: true } : {}) } });
    const t = buildTrap(TRAP_BITE);
    const f = buildFuseBox(FUSE_BITE);
    trap = t;
    fuse = f;
    const offTrap = host.addObject(t.object);
    const offFuse = host.addObject(f.object);
    const offCol = host.addColliders?.(trapColliders(), 'm44_trap');
    // The way on past the dock's lip (the link fires over it): P6-021's lip was a striped wall and nothing else.
    const lip = host.anchor('dock_lip');
    const gully = lip ? buildGully([lip[0], 0, lip[2] - 0.05], 0) : null;
    const offGully = gully ? host.addObject(gully.object) : null;
    removers.push(() => {
      offTrap();
      offFuse();
      offGully?.();
      offCol?.();
      t.dispose();
      f.dispose();
      gully?.dispose();
    });
    if (done(M44.wires)) host.stageRegion?.({ facility: { wires: 'cut' } });
    if (done(M44.valve)) host.stageRegion?.({ facility: { sprinklers: true, staffOut: true } });
    if (done(M44.lock)) t.open(true);
    if (done(M44.fuse)) {
      f.blow(true);
      callMenOff();
    }
    const offGnawTrap = host.addGnawable?.({
      id: 'm44_trap_string',
      kind: 'string',
      prompt: 'Free the prisoner',
      pos: TRAP_BITE,
      time: TRAP_TIME,
      reach: 0.22,
      rescue: { who: TRAP_RAT },
      onStage: (s) => t.string.setStage(s),
      onDone: () => {
        t.string.snap();
        t.open();
        trapDoneAt = host.elapsed();
      },
      enabled: () => lineUp && !done(M44.lock) && trapDoneAt === null,
    });
    const offGnawFuse = host.addGnawable?.({
      id: 'm44_fuse_cable',
      kind: 'wire',
      prompt: 'Bite the cable',
      pos: FUSE_BITE,
      time: FUSE_TIME,
      reach: 0.22,
      onStage: (s) => f.cable.setStage(s),
      onDone: () => {
        f.cable.snap();
        f.blow();
        host.bus.emit('sfx:play', { id: 'sfx_cable_gnaw_spark', pos: FUSE_BITE });
        event(EV.fuseCut);
        callMenOff();
        host.complete(M44.fuse);
      },
      enabled: () => cur === M44.fuse,
    });
    removers.push(() => {
      offGnawTrap?.();
      offGnawFuse?.();
    });
    if (done(M44.valve) && !lineUp) spawnAisle();
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    // The first step of this script: a restart after a catch says Ginko's retry line.
    if (!once.has('started')) {
      once.add('started');
      if (host.kept?.(RAN_KEY) && !host.fresh) event(EV.retry);
      host.keep?.(RAN_KEY);
    }
    switch (id) {
      case M44.wires:
        if (host.fresh) fire('start', beat);
        break;
      case M44.valve:
        fire('beat:2', beat);
        break;
      case M44.fuse:
        eventOnce(EV.loadingDock);
        break;
      case M44.gather:
        fire('beat:3', beat);
        eventOnce(EV.optionalGoal);
        break;
      case M44.dock:
        if (dobuClose()) eventOnce(EV.escortRun);
        break;
      case M44.empty:
        queue.clear();
        spawnScene();
        break;
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    enteredAt = host.elapsed();
    queue.prune();
    if (c) enter(c);
  };

  /** A rat was taken: the count, Ginko and Haru's lines, the warning, the fifth fails the run. */
  const onGrab = (id: string): void => {
    if (!id.startsWith('prisoner_') || lost.has(id)) return;
    lost.add(id);
    const n = left();
    event(EV.lineCount, { id, left: n, lost: lost.size });
    fire('event:escort:grabbed');
    if (n <= LINE.warnLeft) eventOnce(EV.escortLow, { left: n });
    if (lost.size >= LINE.failAt && !failed) {
      failed = true;
      host.bus.emit('mission:event', { type: 'prisoners_lost', data: { source: 'm44', left: n } });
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
      if (e.type === 'sprinklers_on') {
        if (cur === M44.valve) {
          // A line said in the step that ends must carry the next one's beat.
          fire('event:sprinklers_on', 3);
          spawnAisle();
          host.complete(M44.valve);
        }
        return;
      }
      if (data.source === 'mission') return;
      if (e.type === 'detected') {
        if (!cooled('detected', COOLDOWN.detected) || cur === M44.talk || cur === M44.empty) return;
        queue.clear();
        host.dialogue.stop?.();
        fire(`event:${EV.detected}`);
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('wire:cut', () => {
      // Its lines outlive the step: the third wire can fall inside the opening's lines.
      if (cur === M44.wires && !once.has('wire')) {
        once.add('wire');
        fire('event:wire:cut', BEAT_OF[M44.valve]);
      }
    }),
    host.bus.on('cages:open', () => {
      if (cur !== M44.wires) return;
      fire('event:cages:open', 2);
      host.complete(M44.wires);
    }),
    host.bus.on('facility:staff', (e) => {
      if (e.phase === 'post') posted.add(e.id);
    }),
    host.bus.on('escort:grabbed', (e) => onGrab(e.id)),
    host.bus.on('prisoners:ride', (e) => {
      if (e.phase === 'board' && cur === M44.belt && !once.has('ride')) {
        once.add('ride');
        fire('event:prisoners:ride');
      }
    }),
    host.bus.on('prisoners:called', () => {
      if (!once.has('called')) {
        once.add('called');
        fire('event:prisoners:called');
      }
    }),
    host.bus.on('dialogue:line', (e) => {
      // The grunt's "They wheeled the old rat out" (the talk's second part): raised for the log and the trigger.
      if (e.line === 'M44_120' && !once.has(EV.cageRoomCleared)) {
        once.add(EV.cageRoomCleared);
        host.emit(EV.cageRoomCleared);
      }
    }),
  ];

  const stepPlaces = (feet: Vec3Tuple): void => {
    if (cur === M44.north) {
      if (flat(feet, NORTH_AT) <= NORTH_NEAR) host.complete(M44.north);
    } else if (cur === M44.lock) {
      if (trapDoneAt !== null && host.elapsed() - trapDoneAt >= RELEASE_BEAT.seconds - 0.4) {
        once.add(EV.prisonersFreed);
        host.emit(EV.prisonersFreed);
        host.complete(M44.lock);
      }
    } else if (cur === M44.gather) {
      const c = host.prisoners?.();
      if (c && c.line === c.total - c.lost && c.home === 0) host.complete(M44.gather);
    } else if (cur === M44.belt) {
      if (feet[2] >= BELT_END_Z) host.complete(M44.belt);
    } else if (cur === M44.culvert && host.region() === FACILITY_ID) {
      // At the lip without them: the link waits for the line.
      if (!lineTogether(host.prisoners?.()) && !once.has('wait_hint')) {
        once.add('wait_hint');
        host.setHint?.('Wait for the line. Press {squeak} to call them on');
      }
    } else if (cur === M44.floor) {
      const a = host.anchor('warehouse_floor');
      const c = host.prisoners?.();
      const together = !lineUp || lineTogether(c, FLOOR_SPREAD);
      if (a && flat(a, feet) <= FLOOR_RADIUS && together) {
        if (floorAt === null) {
          floorAt = host.elapsed();
          // The optional is decided here, before the last step ends (a finale left alone is scored at once).
          if (lost.size === 0) {
            host.bus.emit('mission:event', { type: ALL_OUT, data: { source: 'm44' } });
            event(EV.optionalDone);
          }
        }
        if (quiet() || host.elapsed() - floorAt > 6) host.complete(M44.floor);
      }
    }
  };

  /** The connector and the yard: the line comes out behind Haru once he has walked on past the camera. */
  const stepArrival = (feet: Vec3Tuple): void => {
    if (!arrive || arrive.region !== host.region()) return;
    if (flat(feet, arrive.at) < ARRIVE_ON) return;
    const from = arrive.at;
    arrive = null;
    spawnBehind(from, feet);
  };

  const setupRegion = (feet: Vec3Tuple): void => {
    const r = host.region();
    if (r === ready) return;
    ready = r ?? null;
    if (r === FACILITY_ID) {
      setupFacility();
      return;
    }
    clearProps();
    // The old region's line went with it (`spawnPrisoners` is per region).
    removeLine = null;
    lineUp = false;
    if (r === CONNECTOR_ID) arrive = { at: feet, region: r };
    else if (r === HARBOR_ID) {
      for (const id of lost) host.keep?.(lostKey(id));
      arrive = { at: feet, region: r };
      eventOnce(EV.harborFirstSight, undefined, BEAT_OF[M44.culvert]);
    }
  };

  return {
    step(dt: number): void {
      syncObjective();
      const feet = host.feet();
      if (feet && regionDirty) {
        regionDirty = false;
        ready = null;
        setupRegion(feet);
      }
      if (feet) {
        stepArrival(feet);
        stepPlaces(feet);
      }
      trap?.step(dt);
      fuse?.step(dt);
      queue.step();
      // A rat left far behind calls out, once.
      const c = host.prisoners?.();
      if (c && c.spread > 7 && cur && WITH_LINE.includes(cur as (typeof WITH_LINE)[number]) && c.spread < 11 && quiet()) eventOnce(EV.ratStuck);
      // The grunt's nudge for a player who stands still a long while with the line by him.
      if (feet && (!stillFrom.at || flat(feet, stillFrom.at) > 0.25)) stillFrom = { at: feet, t: host.elapsed() };
      if (cur && WITH_LINE.includes(cur as (typeof WITH_LINE)[number]) && host.elapsed() - Math.max(enteredAt, stillFrom.t) > IDLE_AFTER && quiet() && dobuClose() && !once.has(`idle_${cur}`)) {
        once.add(`idle_${cur}`);
        fire('idle:30');
      }
    },
    dispose(): void {
      for (const off of offs) off();
      clearProps();
      removeLine?.();
      queue.clear();
      host.setMarker(null);
      host.stageRegion?.(null);
    },
  };
}
