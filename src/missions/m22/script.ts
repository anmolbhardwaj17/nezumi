import m22Dialogue from '../../data/dialogue/M22.json';
import * as THREE from 'three';
import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import type { Interactable } from '../../systems/interact';
import { DISH, dishFrame, dishPoint, PIPE } from '../../world/regions/rooftops/layout';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  atWallFoot,
  BEAT_OF,
  EV,
  IDLE_BARK,
  IDLE_NUDGE,
  KEEP,
  LAUNDRY_LINE,
  M22,
  NEST_AT,
  NEST_ARRIVE,
  NEST_DROP,
  NEST_RADIUS,
  NO_CROW_HIT,
  nearGap,
  overRoof,
  queueBeat,
  ROOFTOPS_ID,
  SHINIES,
  SHINY_IDS,
  shinyHome,
  shinyOfProp,
  SPOON_NEAR,
  CP_BALL,
  COVER_SPOTS,
  TEACH,
  type ShinyId,
} from './data';
import { createShinyKit, type ShinyKit } from './shinies';
import { outroFor } from '../outro';

/**
 * The end talk at the nest (the talk objective `m22_end` plays it): with no crow hit all run, Ginko's "Not a feather on you"
 * (`M22_optional_done`) first, then Karasu's reveal (`M22_reveal`: the bonito flakes, the Dobu-kai drop at the Inari shrine).
 */
export const FINALE_ID = 'M22_end_final';

export function composeFinale(file: unknown, noHit: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const clean = noHit ? (defs.get('M22_optional_done')?.lines ?? []) : [];
  // P7-210: the outro runs 20 s or less: Karasu's pay lines (M22_220, M22_222, M22_224) are cut; with no crow hit all run Ginko's
  // praise takes the place of Haru's "A shrine? Why a shrine?" and "One what?" (M22_240, M22_260).
  const keep = noHit ? ['M22_230', 'M22_250'] : ['M22_230', 'M22_240', 'M22_250', 'M22_260'];
  return { id: FINALE_ID, lines: [...clean, ...(defs.get('M22_reveal')?.lines ?? []).filter((l) => keep.includes(l.id ?? ''))] };
}

const PLAY = [M22.shade, M22.ring, M22.cap, M22.bridge, M22.ball] as const;
const AFTER_SHADE = [M22.ring, M22.cap, M22.bridge, M22.ball] as const;

/**
 * P2-116: the objectives during which each M22.json dialogue may start. The opening, the crows' lesson and the bonus on the
 * open roof; the crow and sun reactions all run; the laundry line and the pipe on the way with the ring; the wind and the
 * wall on the bridge and the way back with the ball; the end talk on the end.
 */
export const M22_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M22_open: [M22.shade],
  M22_crows: [M22.shade, M22.ring],
  M22_shadow: [...PLAY],
  M22_dodged: [...PLAY],
  M22_shade: [...PLAY],
  M22_wind: [M22.bridge, M22.ball],
  M22_wall_kick: [M22.ball],
  M22_balance: [M22.ring, M22.cap],
  M22_swing: [M22.shade, M22.ring],
  M22_spoon: [...PLAY],
  M22_cap: [...AFTER_SHADE],
  M22_ring: [...AFTER_SHADE],
  M22_ball: [M22.bridge, M22.ball],
  M22_all_three: [M22.ball],
  M22_reveal: [M22.end],
  M22_caught: [M22.shade],
  M22_retry: [...PLAY],
  M22_idle: [...PLAY],
  M22_optional: [M22.shade, M22.ring, M22.cap],
  M22_optional_done: [M22.end],
  M22_gust_warn: [M22.cap, M22.bridge, M22.ball],
  M22_cover: [...PLAY],
  [FINALE_ID]: [M22.end],
};

/**
 * P2-116: M22's instruction lines: "Jump between them, not into them" and "Wind pushes hardest on a jump" (the bridge and the
 * way back), "Jump at it. Jump again the moment you touch it" (the wall on roof C), "Under the sun, you are a snack. Hide." (on the open
 * roof A, the opening's objective: a later hit gets the crow's own bark).
 */
export const M22_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M22_100: [M22.bridge, M22.ball],
  M22_105: [M22.bridge, M22.ball],
  M22_110: [M22.ball],
  M22_270: [M22.shade],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M22_060', 'M22_070', 'M22_080', 'M22_120', 'M22_130', 'M22_140', 'M22_150', 'M22_160', 'M22_170', 'M22_180', 'M22_190', 'M22_200', 'M22_210', 'M22_270', 'M22_280', 'M22_315', 'M22_325']);

/** A crow reaction line plays at most this often (s): Haru's "Missed me, feathers!". */
const DODGE_LINE_GAP = 25;
const GUST_LINE_GAP = 20;
/** The rat moved this far (m) from where it stood: progress (the idle nudges wait for a rat standing about). */
const MOVED = 0.5;
/** A shiny thing that fell off the roofs is put back where it was found this long (s) after the drop. */
const BACK_AFTER = 1.2;

/** Under the shed's eave on route A's lagged pipe, or on the pipe's run (where "Under the pipe" is true). */
const PIPE_COVER = { x0: PIPE.x0 - 0.3, x1: PIPE.x1 + 0.3, z0: PIPE.z - 0.6, z1: PIPE.z + 0.6 } as const;
const flat = (a: Vec3Tuple, b: readonly number[]): number => Math.hypot(a[0] - (b[0] ?? 0), a[2] - (b[2] ?? 0));

/** Where each shiny thing lies in Karasu's nest once given: along the dish's low side, on the bed of grass. */
function nestSpot(i: number): { at: Vec3Tuple; quat: THREE.Quaternion } {
  const f = dishFrame();
  const spots: Array<[number, number]> = [
    [0.0, 0.07],
    [-0.08, -0.03],
    [0.06, -0.06],
  ];
  const [along, side] = spots[i % spots.length] as [number, number];
  const a = -0.17 + along;
  const low = DISH.depth * (Math.hypot(a, side) / DISH.r) ** 2;
  const at = dishPoint(a, side, low + 0.03);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...f.n));
  return { at, quat };
}

/**
 * M22 director. The rooftops by day (clear): three crows (the region's two over roofs A and B, the mission's third over
 * roof A's north east) dive at a rat in the open, and the canopy, the eave, the tank stand are cover; the gusts blow
 * along the canyon under the cable bridge. The three shiny things lie as carry props (the ring in the laundry basket, the
 * bottle cap on the tank lid, the pachinko ball in roof C's box gutter); each deliver objective takes its own one at the nest
 * (the deliver spot is open only for the one asked for). A crow's strike drops the carried thing where the rat stands (the
 * region runtime); one that falls off the roofs is put back where it was found. Lines on the crows' and the gusts' events,
 * the pickups, the lines and pipes walked, Karasu's nudges; the end talk with or without "Not a feather on you".
 */
export function createM22Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m22Dialogue);
  const triggers = triggersOf(m22Dialogue);
  const barkIds = new Set(((m22Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), FINALE_ID]);
  let hit = host.kept?.(KEEP.hit) === true;
  registerDialogue(outroFor('M22', composeFinale(m22Dialogue, !hit)));
  const leads = leadsNow(instructionDialogues(fileDefs, M22_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M22_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M22_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M22_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M22_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M22.shade ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M22_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready = false;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  // The shiny things: the kit this load, each lying one's remover and where it lies, the ones picked up once, given, falling.
  let kit: ShinyKit | null = null;
  const propOff = new Map<ShinyId, () => void>();
  const lying = new Map<ShinyId, Vec3Tuple>();
  const picked = new Set<ShinyId>();
  const givenTo = new Set<ShinyId>(SHINY_IDS.filter((k) => host.done().includes(SHINIES[k].objective)));
  const backAt = new Map<ShinyId, number>();
  let lastDodgeLine = -Infinity;
  let lastGustLine = -Infinity;
  /** P7-178: the crows diving now (a taught dive waits for a sky with no other dive in it). */
  const diving = new Set<string>();
  let taught = host.kept?.(KEEP.taught) === true;
  /**
   * P7-207: until when (sim s) the crows are held off at the opening so Ginko's briefing and the taught dive's hint box never
   * share the screen: released once no story line is on screen or waiting (`TEACH.briefQuiet` s), or at this cap. Null: none.
   */
  let briefHold: number | null = null;
  /** P7-207: no idle nudge before this (sim s): the taught dive's hint line is up. */
  let teachUntil = -Infinity;
  let briefQuietAt: number | null = null;

  /**
   * P7-178: the first lock in the opening step is a taught dive (`TEACH`): the crow holds its lock while the camera looks up at
   * it, the line goes up, the cover gets its tags. Once a run (kept over restarts).
   */
  const teach = (id: string): void => {
    if (taught || cur !== M22.shade || diving.size > 0 || !host.crowTeach) return;
    if (!host.crowTeach({ id, hold: TEACH.hold, calm: TEACH.calm, weight: TEACH.weight })) return;
    taught = true;
    host.keep?.(KEEP.taught);
    host.bus.emit('player:hint', { id: TEACH.hintId, text: TEACH.line, every: true, secs: TEACH.lineSecs });
    teachUntil = host.elapsed() + TEACH.lineSecs;
    host.markCover?.(COVER_SPOTS, TEACH.coverSecs);
    host.emit('crow_teach', { by: id });
  };

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) queue.bark(id);
      else queue.say(id, beat);
    }
  };
  const beatNow = (): number => queueBeat(cur);
  const underPipe = (): boolean => {
    const f = host.feet();
    return !!f && f[0] > PIPE_COVER.x0 && f[0] < PIPE_COVER.x1 && f[2] > PIPE_COVER.z0 && f[2] < PIPE_COVER.z1;
  };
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
    propOff.clear();
    lying.clear();
    backAt.clear();
    kit?.dispose();
    kit = null;
    ready = false;
    host.setMarker(null);
  };

  /** Shiny `k` lying at `at` (its home, or where it was dropped back): a carry prop with its twinkle. */
  const lay = (k: ShinyId, at: Vec3Tuple): void => {
    if (!kit) return;
    propOff.get(k)?.();
    const off = host.addProps([kit.spec(k, at, k === 'cap' ? 0.4 : k === 'ring' ? 1.2 : 0)]);
    let gone = false;
    const remove = (): void => {
      if (!gone) off();
      gone = true;
    };
    propOff.set(k, remove);
    removers.push(remove);
    lying.set(k, at);
    kit.setLying(k, true);
  };

  /** P4-064: a restart at cp_ball (roof C, the ball picked up, not yet given): the ball comes back in the mouth, not the gutter. */
  const ballBack = (): boolean => host.checkpointAnchor() === CP_BALL.anchor && host.current() === M22.ball && !givenTo.has('ball') && host.carrying?.() !== SHINIES.ball.prop;
  const carryBall = (): void => {
    if (!kit || !host.carryProp) return lay('ball', shinyHome('ball'));
    const feet = host.feet() ?? shinyHome('ball');
    // Picked up already in this run (its line said): set before the carry, which may raise a pickup of its own.
    picked.add('ball');
    const off = host.carryProp(kit.spec('ball', feet));
    let gone = false;
    const remove = (): void => {
      if (!gone) off();
      gone = true;
    };
    propOff.set('ball', remove);
    removers.push(remove);
    lying.delete('ball');
    // Carried: no twinkle (a lying thing's glint on a carried one reads as a glow in the mouth).
    kit.setLying('ball', false);
  };

  /** Shiny `k` given: a still copy in Karasu's nest (in the order given). */
  const showGiven = (k: ShinyId): void => {
    if (!kit) return;
    const g = kit.still(k);
    const s = nestSpot([...givenTo].indexOf(k));
    g.position.set(...s.at);
    g.quaternion.copy(s.quat);
    removers.push(host.addObject(g));
  };

  /** The rooftops: the third crow comes with the run (`MissionDef.actors`); the shiny things, the nest's deliver spot. */
  const setup = (): void => {
    teardown();
    ready = true;
    kit = createShinyKit();
    for (const k of SHINY_IDS) {
      if (givenTo.has(k)) showGiven(k);
      else if (k === 'ball' && ballBack()) carryBall();
      else lay(k, shinyHome(k));
    }
    const nest: Interactable = {
      id: NEST_DROP,
      kind: 'deliver',
      pos: NEST_AT,
      radius: NEST_RADIUS,
      prompt: 'Give to Karasu',
      acceptsCarry: true,
      needsCarry: true,
      anyFacing: true,
      // Open only for the shiny thing the objective asks for (another one stays in the mouth).
      enabled: () => {
        const k = shinyOfProp(host.carrying?.() ?? null);
        return k !== null && SHINIES[k].objective === host.current();
      },
    };
    removers.push(host.addInteractable(nest));
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M22.shade:
        // Ginko's opening and the crows' lesson (beat 1), then the bonus; after a restart only the lesson.
        if (host.fresh) fire('start', beat);
        fire(`beat:${BEAT_OF[id] ?? 1}`, beat);
        if (!taught) briefHold = host.elapsed() + TEACH.briefMax;
        once(EV.optionalGoal);
        break;
      case M22.bridge:
        // At the cable bridge: the wind (beat 2).
        fire(`beat:${BEAT_OF[id] ?? 2}`, beat);
        break;
      case M22.end:
        // The outro (M22_outro) plays the composed end talk; no crow hit all run marks the optional (a raw event for the def's
        // onEvent: the runtime's own `mission` events never reach it).
        queue.yieldStage(); // P7-180: the outro step: nothing more from our queue (the line on screen finishes)
        if (!hit) {
          host.bus.emit('mission:event', { type: NO_CROW_HIT.id, data: { source: 'm22' } });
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
      if (data.source === 'mission') return;
      const now = host.elapsed();
      switch (e.type) {
        // Haru's momentary reactions (the shadow growing, a dodge, a crow giving up over cover) only when nothing else is
        // being said: a moment later they are stale (P3-045's rule for momentary lines).
        case 'crow_shadow':
          if (!said.has('crow_shadow') && !queue.busy) {
            said.add('crow_shadow');
            fire('event:crow_shadow', beatNow());
          }
          break;
        case 'crow_dodged':
          if (now - lastDodgeLine >= DODGE_LINE_GAP && !queue.busy) {
            lastDodgeLine = now;
            fire('event:crow_dodged', beatNow());
          }
          break;
        case 'crow_cover':
          // Haru's line names the pipe: said when the cover was the lagged pipe's eave or the pipe's run (route A's line).
          if (!said.has('crow_cover') && !queue.busy && underPipe()) {
            said.add('crow_cover');
            fire('event:crow_cover', beatNow());
          }
          break;
        case 'crow_hit':
          // The optional is lost (kept over restarts); Ginko's "Under the sun, you are a snack" the first time on the open
          // roof of the opening, else the crow's own "Kaa! Too slow!".
          if (!hit) {
            hit = true;
            host.keep?.(KEEP.hit);
            registerDialogue(outroFor('M22', composeFinale(m22Dialogue, false)));
          }
          if (!said.has('crow_hit') && cur === M22.shade) {
            said.add('crow_hit');
            queue.say('M22_caught', beatNow());
          } else queue.bark('M22_b01');
          break;
      }
    }),
    host.bus.on('ai:crow', (e) => {
      if (e.phase === 'dive') diving.add(e.id);
      else if (e.phase === 'hit' || e.phase === 'miss' || e.phase === 'roost') diving.delete(e.id);
      if (e.phase === 'lock') {
        const wasTaught = taught;
        teach(e.id);
        // The first lock of the run: Haru stood in open sun. P7-207: when that lock is the taught dive its hint says it, so
        // Ginko's line stays unsaid (the event is still raised): one text box at a time.
        if (!wasTaught && taught && !said.has(EV.exposed)) {
          said.add(EV.exposed);
          host.emit(EV.exposed, { by: e.id });
        } else once(EV.exposed, { by: e.id });
      }
    }),
    host.bus.on('gust:phase', (e) => {
      if (e.to !== 'warning') return;
      const feet = host.feet();
      const now = host.elapsed();
      if (!feet || !nearGap(feet) || now - lastGustLine < GUST_LINE_GAP) return;
      if (cur !== M22.cap && cur !== M22.bridge && cur !== M22.ball) return;
      lastGustLine = now;
      event(EV.gust, { zone: e.zone });
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('item:pickup', (e) => {
      const k = shinyOfProp(e.id);
      if (!k) return;
      progressAt = host.elapsed();
      lying.delete(k);
      backAt.delete(k);
      kit?.setLying(k, false);
      // P4-064: the ball picked up on roof C (the way back over the cable ahead): the checkpoint there (a zone the def lists).
      if (k === 'ball' && cur === M22.ball) host.bus.emit('mission:event', { type: 'checkpoint', data: { id: CP_BALL.zone, source: 'm22' } });
      if (picked.has(k)) return;
      picked.add(k);
      event(SHINIES[k].event, { shiny: k });
      if (new Set([...picked, ...givenTo]).size >= SHINY_IDS.length) once(EV.threeShinies);
    }),
    host.bus.on('item:drop', (e) => {
      const k = shinyOfProp(e.id);
      if (!k) return;
      lying.set(k, [...e.pos]);
      kit?.setLying(k, true);
      // Dropped over a street (a crow's strike on the cable bridge, at a roof's edge): it falls; it is put back home.
      if (!overRoof(e.pos[0], e.pos[2])) backAt.set(k, host.elapsed() + BACK_AFTER);
    }),
    host.bus.on('item:deliver', (e) => {
      const k = shinyOfProp(e.id);
      if (!k || e.at !== NEST_DROP) return;
      progressAt = host.elapsed();
      propOff.get(k)?.();
      propOff.delete(k);
      lying.delete(k);
      givenTo.add(k);
      showGiven(k);
      host.emit(EV.given, { shiny: k });
    }),
    host.bus.on('player:mode', (e) => {
      if (e.to !== 'balance') return;
      const feet = host.feet();
      if (!feet) return;
      // Which line: the laundry line (route A's first), the lagged parapet pipe east of its riser, else the cable bridge.
      if (Math.abs(feet[2] - PIPE.z) < 0.2 && feet[0] < PIPE.x0 + 0.02) once(EV.laundryLine, { line: LAUNDRY_LINE });
      else if (Math.abs(feet[2] - PIPE.z) < 0.2 && feet[0] < PIPE.x1 + 0.05) once(EV.balancePipe, { line: 'parapet_pipe' });
    }),
  ];

  /** The marker: on the shiny thing the objective asks for while it lies somewhere, else the objective's own (the nest). */
  const mark = (): void => {
    const k = SHINY_IDS.find((s) => SHINIES[s].objective === cur);
    if (!k || host.carrying?.() === SHINIES[k].prop) return host.setMarker(null);
    // Where it lies now (a roll or a strike may have kicked it off the spot it was laid or dropped on).
    const at = lying.has(k) ? (kit?.where(k) ?? lying.get(k)) : undefined;
    host.setMarker(at ? [at[0], at[1] + 0.05, at[2]] : null);
  };

  /** Where the rat last moved from: half a metre away from it is progress (Karasu's nudges are for a rat standing about). */
  let movedFrom: Vec3Tuple | null = null;
  const stepRoofs = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!movedFrom || Math.hypot(feet[0] - movedFrom[0], feet[1] - movedFrom[1], feet[2] - movedFrom[2]) > MOVED) {
      movedFrom = [...feet];
      progressAt = now;
    }
    // Karasu's "Come closer" the first time the rat stands at his nest.
    if (flat(feet, NEST_AT) < NEST_ARRIVE && Math.abs(feet[1] - NEST_AT[1]) < 0.1) once(EV.nestArrive);
    // Denki's spoon on roof B (route B's way up onto the tank stand).
    if (flat(feet, SPOON_NEAR.at) < SPOON_NEAR.r && Math.abs(feet[1] - SPOON_NEAR.at[1]) < 0.2) once(EV.spoon);
    // On roof C with the ball, at the foot of the parapet: the wall to get back up.
    if (cur === M22.ball && host.carrying?.() === SHINIES.ball.prop && atWallFoot(feet)) once(EV.tallWall);
    // Shiny things that fell off the roofs: back where they were found.
    for (const [k, t] of backAt) {
      if (now < t) continue;
      backAt.delete(k);
      if (host.carrying?.() === SHINIES[k].prop || givenTo.has(k)) continue;
      lay(k, shinyHome(k));
      host.emit(EV.shinyBack, { shiny: k });
    }
    mark();
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && (regionDirty || (region === ROOFTOPS_ID) !== ready)) {
        regionDirty = false;
        if (region === ROOFTOPS_ID) setup();
        else if (ready) teardown();
      }
      if (feet && ready) stepRoofs(feet);
      queue.step();
      if (briefHold !== null) {
        // P7-207: the sky waits for Ginko's briefing (a rolling calm; the teach's own calm takes over after).
        if (queue.busy) briefQuietAt = null;
        else briefQuietAt ??= now;
        if (cur !== M22.shade || now >= briefHold || (briefQuietAt !== null && now - briefQuietAt >= TEACH.briefQuiet)) briefHold = null;
        else host.crowsCalm?.(0.4);
      }
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy && briefHold === null && now >= teachUntil) {
        if (now - progressAt > IDLE_NUDGE && !idleFired.has('nudge')) {
          idleFired.add('nudge');
          fire(`idle:${IDLE_NUDGE}`, beatNow());
        } else if (now - progressAt > IDLE_BARK && !idleFired.has('bark')) {
          idleFired.add('bark');
          fire(`idle:${IDLE_BARK}`, beatNow());
        }
      }
    },
    // P2-164: the shiny things come with the rooftops' load (built and compiled with the region on a trip).
    arrivalFor: (region: string) => {
      if (region !== ROOFTOPS_ID) return null;
      return {
        warm: (): { objects: Object3D[]; dispose(): void } => {
          const k = createShinyKit();
          return { objects: SHINY_IDS.map((s) => k.spec(s, shinyHome(s)).mesh), dispose: () => k.dispose() };
        },
      };
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      teardown();
    },
  };
}
