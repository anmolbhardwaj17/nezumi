import m35Dialogue from '../../data/dialogue/M35.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { CODE_KEY } from '../m26/data';
import {
  BARK_NEAR,
  byGrille,
  EV,
  HALL_END,
  HALL_END_RADIUS,
  IDLE_BARKS,
  IDLE_NUDGE,
  inCameraRoom,
  inEvidenceRoom,
  inHall,
  inLobby,
  inOffice,
  isTube,
  KEEP,
  KEPT_TUBE,
  KOBAN_ID,
  M35,
  MORI_AWAY,
  MORI_SEAT,
  onStairs,
  queueBeat,
  TUBE_IDS,
} from './data';
import { outroFor } from '../outro';

/**
 * The end talk at the exit vent (the talk objective `m35_end`): Ginko's and Denki's end lines (M35_end), and with no detection
 * all run Ginko's "A ghost." (M35_optional_done).
 */
export const FINALE_ID = 'M35_end_final';

export function composeFinale(file: unknown, ghost: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M35_end')?.lines ?? [];
  const bonus = ghost ? (defs.get('M35_optional_done')?.lines ?? []) : [];
  // P7-211: the outro runs 20 s or less: on a ghost run Haru's "You did not think it would work?" (M35_250) is cut, Ginko's "A ghost." stays.
  return { id: FINALE_ID, lines: [...end.filter((l) => !ghost || l.id !== 'M35_250'), ...bonus] };
}

const PLAY = [M35.entry, M35.cameras, M35.drawer, M35.keypad, M35.pull, M35.exit] as const;
const PAIR_PLAY = [M35.cameras, M35.drawer] as const;
const INSIDE = [M35.cameras, M35.drawer, M35.keypad, M35.pull, M35.exit] as const;

/**
 * P2-116: the objectives during which each M35.json dialogue may start. The opening and the choice at the vents; the vent's
 * lines as the pair opens (the entry ends at once); the pair's lines (the cameras, the cable, the sweep, Mori, the drawer)
 * while either member is open (the gnaw's and the drawer's may land as the keypad step starts); the pipe and the chain where
 * the routes have them; the pad's lines at the pad; the magnet's in the evidence room; the escape on the way out.
 */
export const M35_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M35_open: [M35.entry],
  M35_choice: [M35.entry],
  M35_optional: [M35.entry, ...PAIR_PLAY],
  M35_ventA: [M35.entry, ...PAIR_PLAY],
  M35_ventB: [M35.entry, ...PAIR_PLAY],
  M35_order: [...PAIR_PLAY],
  M35_halls: [...PAIR_PLAY],
  M35_cam_time: [...PAIR_PLAY, M35.keypad],
  M35_feed: [...PAIR_PLAY],
  M35_feed_cut: [...PAIR_PLAY, M35.keypad],
  M35_pipe: [...PAIR_PLAY, M35.keypad],
  M35_swing: [...PAIR_PLAY, M35.pull],
  M35_mori: [...PAIR_PLAY],
  M35_mori_station: [...INSIDE],
  M35_drawer_hint: [...PAIR_PLAY],
  M35_drawer: [...PAIR_PLAY, M35.keypad],
  M35_tag: [...PAIR_PLAY, M35.keypad],
  M35_keypad: [M35.keypad],
  M35_keypad_right: [M35.keypad],
  M35_keypad_wrong: [M35.keypad],
  M35_keypad_alarm: [M35.keypad],
  M35_keypad_ok: [M35.keypad, M35.pull],
  M35_magnet: [M35.pull],
  M35_magnet_hint: [M35.pull],
  M35_pull: [M35.pull],
  M35_clink: [M35.pull],
  M35_exit: [M35.exit],
  M35_end: [M35.end],
  M35_optional_done: [M35.end],
  [FINALE_ID]: [M35.end],
  M35_caught: [...PLAY],
  M35_retry: [...PLAY],
  M35_idle: [...PLAY],
};

/** Ginko's catch line at most this often (s). */
const CAUGHT_GAP = 15;
const MOVED = 0.5;
/** A HUD warning stands in for the step's own hint this long (s). */
const WARN_FOR = 10;
/** The keypad cover tag is seen in the drawer this long after it opens (s). */
const TAG_AFTER = 1.2;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/** The keypad step's hint: the code from Mori's page, plate by plate, and the alarm rule (Anmol 2026-10-31: say it first). */
export const padHint = (code: string | null): string =>
  code ? `Stand still on each plate in turn: ${code.split('').join(' ')}. Three wrong plates ring the alarm` : 'Stand still on each plate of Mori\'s code. Three wrong plates ring the alarm';

/** The HUD warnings (Anmol 2026-10-31: tell the player the officer is coming before he comes). */
export const WARN = {
  feedCut: 'Leave the camera room: an officer comes to check it in about 20 s',
  check: 'Hide: an officer is on his way to look at the cameras',
} as const;

/**
 * M35 director (P5-021). The Kurohama police station at night in the rain: the station's staff work on their own schedule
 * (koban/staff.ts: the desk sitter, the hall pair's rounds, the door watch, Mori at his desk and his coffee runs), the four
 * cameras watch, the heist kit's pad, drawer and entry zones are the region's (koban/wing.ts). The script judges the pair (the
 * cameras by the gnaw or by reaching the hall's east end; the drawer), keeps the pad dark until the pair is done, stows each
 * capsule tube the magnet pulls into the mouth but the last, stages a checkpoint load (the pad open, the tubes taken), and
 * raises the events M35.json's lines hang on.
 */
export function createM35Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m35Dialogue);
  const triggers = triggersOf(m35Dialogue);
  const barks = ((m35Dialogue as { barks?: Array<{ id: string; speaker: string }> }).barks ?? []);
  const barkSpeaker = new Map(barks.map((b) => [b.id, b.speaker]));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkSpeaker.keys(), FINALE_ID]);
  let seen = host.kept?.(KEEP.seen) === true;
  registerDialogue(outroFor('M35', composeFinale(m35Dialogue, !seen)));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M35_LINE_OBJECTIVES, () => host.current()));
  const code = host.secretCode?.(CODE_KEY) ?? null;

  let cur: string | null = null;
  let progressAt = host.elapsed();
  const idleFired = new Set<string>();
  let regionDirty = true;
  let staged = false;
  let stepped = false;
  const said = new Set<string>();
  const done = (id: string): boolean => host.done().includes(id);
  let lastCaught = -Infinity;
  let feetNow: Vec3Tuple | null = null;
  let feedCut = false;
  let padOpened = false;
  let padLive = false;
  /** Capsule tubes pulled into the mouth this run (stowed but the last). */
  const pulled = new Set<string>();
  let tagAt: number | null = null;
  let warnAt: number | null = null;
  /** Mori: up from his chair (away), and walking back to it. */
  let moriUp = false;
  let moriBackSaid = false;
  let drawerIsOpen = false;

  const nearest = (archetype: string): number => {
    if (!feetNow) return Infinity;
    let best = Infinity;
    for (const g of host.guards()) if (g.archetype === archetype) best = Math.min(best, Math.hypot(g.pos[0] - feetNow[0], g.pos[1] - feetNow[1], g.pos[2] - feetNow[2]));
    return best;
  };
  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      const sp = barkSpeaker.get(id);
      if (sp !== undefined) {
        // A station man's bark plays only with one of them near (his voice carries 12 m).
        if (nearest(sp) <= BARK_NEAR) queue.bark(id);
      } else queue.say(id, beat);
    }
  };
  const beatNow = (): number => queueBeat(cur);
  const event = (type: string, data?: Record<string, unknown>, beat = beatNow()): void => {
    host.emit(type, data);
    fire(`event:${type}`, beat);
  };
  const once = (type: string, data?: Record<string, unknown>, beat = beatNow()): void => {
    if (said.has(type)) return;
    said.add(type);
    event(type, data, beat);
  };
  const warn = (text: string): void => {
    host.setHint?.(text);
    warnAt = host.elapsed();
  };

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry, undefined, 1);
  host.keep?.(KEEP.ran);

  /** Someone saw Haru (a station man went alert, a camera spotted him): the Ghost bonus is gone. */
  const sawHaru = (by: string): void => {
    const now = host.elapsed();
    if (!seen) {
      seen = true;
      host.keep?.(KEEP.seen);
      registerDialogue(outroFor('M35', composeFinale(m35Dialogue, false)));
    }
    if (done(M35.pull)) once(EV.capsulesMissed, { by });
    if (now - lastCaught >= CAUGHT_GAP) {
      lastCaught = now;
      fire(`event:${EV.detected}`, beatNow());
    }
  };

  /** The pad takes the code only once the pair is done (dark until then: the cover tag from Mori's drawer). */
  const pairDone = (): boolean => done(M35.cameras) && done(M35.drawer);
  const livePad = (): void => {
    if (padLive || !pairDone()) return;
    padLive = true;
    host.stageRegion?.({ heist: { code } });
  };

  /** The first step in the koban after a load: the pad (dark, live or open), the page's code, the tubes after the pull. */
  const stage = (): void => {
    staged = true;
    padLive = pairDone();
    host.stageRegion?.({ heist: { reset: true, code, ...(padLive ? {} : { dark: true }), ...(done(M35.keypad) ? { open: true } : {}) } });
    if (done(M35.pull) && !done(M35.exit)) {
      // A load at the checkpoint after the pull: eleven tubes stowed, the twelfth in the mouth (its pickup is not news).
      for (const id of TUBE_IDS) {
        pulled.add(id);
        if (id !== KEPT_TUBE) host.stowProp?.(id);
      }
      said.add(EV.capsulesTaken);
      host.takeProp?.(KEPT_TUBE);
    }
    // A load at the checkpoint after the entry, by a run that took vent A: back on the duct inside vent A.
    if (!stepped && !host.fresh && !done(M35.keypad) && host.kept?.(KEEP.ventA) && host.checkpointAnchor() !== 'vent_a_in') host.placePlayer('vent_a_in');
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M35.entry:
        if (host.fresh && !said.has('start')) {
          said.add('start');
          fire('start', beat);
        }
        if (!said.has('beat:1')) {
          said.add('beat:1');
          fire('beat:1', beat);
        }
        break;
      case M35.cameras:
      case M35.drawer:
        if (!said.has('beat:2')) {
          said.add('beat:2');
          if (!said.has(EV.optionalGoal)) {
            said.add(EV.optionalGoal);
            host.emit(EV.optionalGoal);
            fire(`event:${EV.optionalGoal}`, beat);
          }
          once(EV.orderHint, undefined, beat);
          fire('beat:2', beat);
        }
        break;
      case M35.keypad:
        livePad();
        host.setHint?.(padHint(code));
        if (padOpened) host.complete(M35.keypad);
        else if (!said.has('beat:3')) {
          said.add('beat:3');
          fire('beat:3', beat);
        }
        break;
      case M35.pull:
        if (!said.has('beat:4')) {
          said.add('beat:4');
          fire('beat:4', beat);
        }
        break;
      case M35.exit:
        once(EV.capsulesTaken, { tubes: pulled.size }, beat);
        break;
      case M35.end:
        queue.yieldStage(); // P7-180: the outro step: nothing more from our queue (the line on screen finishes)
        if (!seen) host.bus.emit('mission:event', { type: EV.optionalDone, data: { source: 'm35' } });
        break;
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    progressAt = host.elapsed();
    idleFired.clear();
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
      const data = (e.data ?? {}) as { source?: string; by?: string };
      if (data.source === 'mission') return;
      // A koban camera's alert is a detection for the grade (the camera raises no `detected` itself).
      if (e.type === 'camera_spotted') {
        host.bus.emit('mission:event', { type: EV.detected, data: { source: 'm35_camera', by: data.by ?? 'camera' } });
        return;
      }
      if (e.type === EV.detected) sawHaru(String(data.by ?? '?'));
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
      staged = false;
    }),
    host.bus.on('heist:entry', (e) => {
      if (done(M35.entry)) return;
      const a = e.id === 'vent_a';
      host.keep?.(a ? KEEP.ventA : KEEP.ventB);
      progressAt = host.elapsed();
      host.complete(M35.entry);
      // The entry ends at once: its lines carry the pair's beat.
      once(a ? EV.ventA : EV.ventB, { pos: e.pos }, queueBeat(M35.cameras));
    }),
    host.bus.on('camera:blind', () => {
      if (feedCut) return;
      feedCut = true;
      progressAt = host.elapsed();
      once(EV.feedCut);
      if (done(M35.entry) && !done(M35.cameras)) host.complete(M35.cameras);
      warn(WARN.feedCut);
    }),
    host.bus.on('ai:patrol', (e) => {
      if (e.phase === 'check') warn(WARN.check);
      if (e.phase === 'checked') once(EV.cameraCheck, { id: e.id });
    }),
    host.bus.on('drawer:open', (e) => {
      if (e.id !== 'mori') return;
      drawerIsOpen = true;
      progressAt = host.elapsed();
      if (done(M35.entry) && !done(M35.drawer)) host.complete(M35.drawer);
      once(EV.drawerOpen, { item: e.item });
      tagAt = host.elapsed();
    }),
    host.bus.on('keypad:digit', () => {
      progressAt = host.elapsed();
      once(EV.keypadRight);
    }),
    host.bus.on('keypad:wrong', (e) => {
      progressAt = host.elapsed();
      event(EV.keypadWrong, { key: e.key, wrongs: e.wrongs });
    }),
    host.bus.on('heist:alarm', () => {
      // Urgent: the alarm cuts whatever waits.
      queue.clear();
      event(EV.keypadAlarm);
    }),
    host.bus.on('keypad:ok', () => {
      padOpened = true;
      progressAt = host.elapsed();
      if (host.current() === M35.keypad) host.complete(M35.keypad);
      // The pad opens and the keypad step ends at once: Haru's "Click." carries the pull's beat.
      once(EV.keypadOk, undefined, queueBeat(M35.pull));
    }),
    host.bus.on('magnet:pull', (e) => {
      progressAt = host.elapsed();
      once(EV.magnetPull, { id: e.id, via: e.via, dist: e.dist });
    }),
    host.bus.on('magnet:clink', (e) => {
      if (e.phase === 'land') once(EV.magnetClink);
    }),
    host.bus.on('player:mode', (e) => {
      if (host.region() !== KOBAN_ID) return;
      if (e.to === 'balance') once(EV.pipeBalance);
      if (e.to === 'swing') once(EV.chainSwing);
    }),
  ];

  /** Where the rat last moved from: half a metre away from it is progress (the nudges are for a rat standing about). */
  let movedFrom: Vec3Tuple | null = null;
  const stepKoban = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!movedFrom || flat(feet, movedFrom) > MOVED || Math.abs(feet[1] - movedFrom[1]) > MOVED) {
      movedFrom = [...feet];
      progressAt = now;
    }
    const pairOpen = done(M35.entry) && !pairDone();
    // The cameras passed by timing them: the hall's east end (under the east camera, before the evidence wing).
    if (done(M35.entry) && !done(M35.cameras) && flat(feet, HALL_END) < HALL_END_RADIUS && feet[1] < 0.3) host.complete(M35.cameras);
    if (pairOpen && !feedCut) {
      if (inHall(feet) || inLobby(feet) || onStairs(feet)) once(EV.cameraSweep);
      if (!done(M35.cameras) && (byGrille(feet) || inCameraRoom(feet))) once(EV.feedCable);
    }
    if (pairOpen && !done(M35.drawer) && inOffice(feet)) once(EV.drawerHint);
    if (cur === M35.pull && inEvidenceRoom(feet)) once(EV.magnetHint);
    livePad();

    // Mori: up for his coffee, back to his chair, and sat down again in front of his open drawer.
    const mori = host.guards().find((g) => g.archetype === 'mori');
    if (mori) {
      const d = flat(mori.pos, MORI_SEAT);
      if (!moriUp && d > MORI_AWAY) {
        moriUp = true;
        moriBackSaid = false;
        if (inOffice(feet) && !done(M35.drawer)) once(EV.moriCoffee, { pos: mori.pos });
      } else if (moriUp && d < 0.15) {
        moriUp = false;
        if (drawerIsOpen && nearest('mori') <= BARK_NEAR) once(EV.drawerNoticed);
      }
      if (moriUp && !moriBackSaid && d < 1.6 && mori.goal && flat(mori.goal, MORI_SEAT) < 0.3 && inOffice(feet)) {
        moriBackSaid = true;
        once(EV.moriBack);
      }
    }

    // The pull: each tube the magnet lands in the mouth is stowed, but the twelfth (carried out).
    if (cur === M35.pull) {
      const c = host.carrying?.() ?? null;
      if (c && isTube(c) && !pulled.has(c)) {
        pulled.add(c);
        progressAt = now;
        if (pulled.size < TUBE_IDS.length) host.stowProp?.(c);
      }
    }
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      syncObjective();
      const region = host.region();
      const feet = host.feet();
      feetNow = feet;
      if (feet && region === KOBAN_ID && (regionDirty || !staged)) {
        regionDirty = false;
        stage();
      }
      if (feet && region === KOBAN_ID) stepKoban(feet);
      if (tagAt !== null && now - tagAt >= TAG_AFTER) {
        tagAt = null;
        once(EV.gotTag);
      }
      if (warnAt !== null && now - warnAt > WARN_FOR) {
        warnAt = null;
        host.setHint?.(cur === M35.keypad ? padHint(code) : null);
      }
      queue.step();
      stepped = true;
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy) {
        if (now - progressAt > IDLE_NUDGE && !idleFired.has('nudge')) {
          idleFired.add('nudge');
          fire(`idle:${IDLE_NUDGE}`, beatNow());
        }
        for (const t of IDLE_BARKS) {
          if (now - progressAt > t && !idleFired.has(`bark${t}`)) {
            idleFired.add(`bark${t}`);
            fire(`idle:${t}`, beatNow());
          }
        }
      }
    },
    dispose(): void {
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
    },
  };
}

