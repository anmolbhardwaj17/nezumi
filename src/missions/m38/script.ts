import m38Dialogue from '../../data/dialogue/M38.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, DROP_ALL, lineAllowed } from '../../narrative/queue';
import { LOCKERS, TOWEL } from '../../world/regions/sento/layout';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  ATTENDANT_ID,
  BARK_NEAR,
  CAT_ID,
  CHASE_NEAR,
  DOOR_HALL,
  DOOR_RADIUS,
  DRAINS_ID,
  ESCAPE_STEAM,
  EV,
  GRATE_RADIUS,
  GRUNT_IDS,
  GRUNTS,
  inBoilerRoom,
  inHall,
  inSteam,
  inSump,
  KEEP,
  M38,
  MEET,
  MEET_RADIUS,
  queueBeat,
  SCRAP,
  SENTO_ID,
  SLIDE_HEAD,
  SLIDE_NEAR,
  TALK_LIGHT,
  TRAP_CUTSCENE,
  WITH_HER,
} from './data';

/** The opening talk at the entrance (the talk objective `m38_brief`): Tetsu's den brief (unseen) and Ginko beside Haru. */
export const BRIEF_ID = 'M38_brief';
/** The end talk on the storm drains' landing (the talk objective `m38_end`): M38_end, and Ginko's bonus line when earned. */
export const FINALE_ID = 'M38_end_final';

export function composeBrief(file: unknown): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  return { id: BRIEF_ID, lines: [...(defs.get('M38_open')?.lines ?? [])] };
}

export function composeFinale(file: unknown, unhurt: boolean): DialogueDef {
  const defs = new Map(defs_(file));
  const grate = defs.get('M38_grate')?.lines ?? [];
  const end = defs.get('M38_end')?.lines ?? [];
  const bonus = unhurt ? (defs.get('M38_optional_done')?.lines ?? []) : [];
  return { id: FINALE_ID, lines: [...grate, ...end, ...bonus] };
}
const defs_ = (file: unknown): Array<[string, DialogueDef]> => defsFromFile(file).map((d) => [d.id, d]);

const SNEAK = [M38.changing, M38.hall, M38.boiler] as const;
const TRAP = [M38.cat, M38.fight] as const;
const OUT = [M38.escape, M38.outflow, M38.home] as const;
const PLAY = [...SNEAK, ...TRAP, ...OUT] as const;

/**
 * P2-116: the objectives during which each M38.json dialogue may start. The brief is the talk; the commands, the bonus and the
 * bathhouse lines on the way in; the cutscene plays the meeting's and the trap's own lines (never these); the cat, the shield
 * fight; the escape's lines out of the boiler room to the slide; the drain at the slide; the grate and the end talk.
 */
export const M38_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M38_open: [M38.brief],
  [BRIEF_ID]: [M38.brief],
  M38_entry: [M38.changing, M38.hall],
  M38_command: [M38.changing, M38.hall],
  M38_optional: [M38.changing, M38.hall],
  M38_distract: [...SNEAK, ...OUT],
  M38_wallkick: [M38.changing, M38.hall],
  M38_balance: [M38.changing, M38.hall],
  M38_boiler: [M38.hall, M38.boiler],
  M38_envoy: [M38.trap],
  M38_trap: [M38.trap],
  M38_scrap_hint: [M38.cat],
  M38_scrap: [M38.cat, M38.fight],
  M38_cat_turned: [M38.cat, M38.fight],
  M38_shield_start: [M38.cat, M38.fight],
  M38_shield: [M38.fight],
  M38_perfect: [M38.fight],
  M38_shield_won: [M38.fight, M38.escape],
  M38_escape: [M38.escape],
  M38_swing: [M38.escape],
  M38_steam: [M38.escape],
  M38_drain: [M38.escape, M38.outflow],
  M38_grate: [M38.home, M38.end],
  M38_end: [M38.end],
  M38_optional_done: [M38.end],
  [FINALE_ID]: [M38.end],
  M38_ginko_hurt: [...PLAY],
  M38_ginko_out: [...PLAY],
  M38_caught: [...SNEAK, ...OUT],
  M38_retry: [...PLAY],
  M38_idle: [...PLAY],
  M38_wait: [...PLAY],
  M38_follow: [...PLAY],
  M38_ready: [...SNEAK, ...OUT],
  M38_back: [...SNEAK, ...OUT],
  M38_call: [...PLAY],
};

/** The dialogues the cutscene plays itself (the meeting and the trap): never fired from a trigger. */
const CUTSCENE_DIALOGUES = new Set(['M38_envoy', 'M38_trap']);

/** Lines at most this often (s): Ginko's catch line. */
const CAUGHT_GAP = 15;
/** Seconds without progress before Ginko's nudge (`idle:30`) and the attendant's barks (`idle:30`, `idle:50`). */
const IDLE_NUDGE = 30;
const IDLE_BARK = 50;
const MOVED = 0.5;
/** The attendant's barks play only with him this close to Haru (m): a human's voice carries 12 m. */
const HUMAN_NEAR = 10;
const HALF_PI = Math.PI / 2;
/** Seconds after Ginko's spawn when her call is not voiced; seconds she must stay stuck before it is. */
const CALL_QUIET = 3;
const CALL_HOLD = 2;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const dist3 = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
/** Up the bath towel at the lockers' west end (a climb) or on the locker tops. */
const onTowel = (p: Vec3Tuple): boolean => p[1] > 0.3 && p[0] < TOWEL.x + 0.15 && p[2] < LOCKERS.z1 + 0.05;
const onTops = (p: Vec3Tuple): boolean => p[1] > LOCKERS.top - 0.08 && p[1] < LOCKERS.top + 0.2 && p[2] < LOCKERS.z1 && p[0] > LOCKERS.x0;

/**
 * M38 director (P5-024). The bathhouse truce on a clear night: Ginko goes with Haru as the ally escort (P5-023: she follows
 * his trail, waits on `ally_hold`, runs off to rattle something on `ally_distract`), past the attendant and the dozing
 * bathers to the boiler room's staff door; the envoy waits by the firewood (`MissionDef.cast`); the meeting and the trap are
 * the cutscene `M38_trap`; then the hired market cat (turned by a fish scrap) and the two door grunts (the shield fight); the
 * escape out the door, through the hall's steam and down the drain slide into the sump, the outflow pipe into the storm
 * drains, down the tunnel and through the junk gate to the grate. The script spawns Ginko at every load (her pips carried in
 * the run), the cat and the grunts after the trap (a skip too), judges the steps it owns, and raises the events M38.json's
 * lines hang on.
 */
export function createM38Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m38Dialogue);
  const triggers = triggersOf(m38Dialogue);
  const barks = (m38Dialogue as { barks?: Array<{ id: string; speaker: string }> }).barks ?? [];
  const barkIds = new Set(barks.map((b) => b.id));
  const barkSpeaker = new Map(barks.map((b) => [b.id, b.speaker]));
  const known = new Set([...fileDefs.filter((d) => !CUTSCENE_DIALOGUES.has(d.id)).map((d) => d.id), ...barkIds]);
  let hurt = host.kept?.(KEEP.hurt) === true;
  registerDialogue(composeBrief(m38Dialogue));
  registerDialogue(composeFinale(m38Dialogue, !hurt));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M38_LINE_OBJECTIVES, () => host.current()));

  let cur: string | null = null;
  let progressAt = host.elapsed();
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  const done = (id: string): boolean => host.done().includes(id);
  let lastCaught = -Infinity;
  let feetNow: Vec3Tuple | null = null;
  /** Ginko's pips in this run (carried over region loads; a restart gives her all three). */
  let pips = 3;
  /** The trap's actors are on stage (the grunts held, the cat lurking or out). */
  let trapSet = false;
  let catSpawned = false;
  let gruntsFree = false;
  /** When Ginko was last spawned (mission clock): her call right after an arrival is not about a climb. */
  let spawnedAt = -Infinity;
  /** Her last call (she cannot follow), waiting to be voiced if she stays stuck. */
  let callAt: { t: number; at: Vec3Tuple } | null = null;

  const grunts = () => (host.rivals?.() ?? []).filter((r) => (GRUNT_IDS as readonly string[]).includes(r.id));
  const gruntNear = (): boolean => !!feetNow && (host.rivals?.() ?? []).some((r) => r.alive && r.mode !== 'gone' && dist3(r.pos, feetNow!) < BARK_NEAR);
  const attendantNear = (): boolean => !!feetNow && host.guards().some((g) => g.id === ATTENDANT_ID && dist3(g.pos, feetNow!) < HUMAN_NEAR);
  const speakerNear = (id: string): boolean => {
    const who = barkSpeaker.get(id);
    if (who === 'attendant') return attendantNear();
    if (who === 'dobu_grunt') return gruntNear();
    return true;
  };
  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) {
        if (speakerNear(id)) queue.bark(id);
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

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry);
  host.keep?.(KEEP.ran);

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    ready = null;
    trapSet = false;
    catSpawned = false;
    gruntsFree = false;
    host.setMarker(null);
  };

  /** Ginko at an anchor (or behind the rat), her pips carried, her commands on, her nav grid built at once. */
  const spawnGinko = (o: { anchor?: string; behind?: number; yaw?: number; order?: 'follow' | 'wait' }): void => {
    spawnedAt = host.elapsed();
    host.ally?.({ op: 'spawn', ...(o.anchor ? { anchor: o.anchor } : {}), ...(o.behind !== undefined ? { behind: o.behind } : {}), ...(o.yaw !== undefined ? { yaw: o.yaw } : {}), pips, commands: true, order: o.order ?? 'follow', nav: true });
  };

  /** The hired cat lurking behind the tank (it springs at the trap's end). */
  const spawnCat = (): void => {
    if (catSpawned) return;
    catSpawned = host.marketCat?.({ op: 'spawn', id: CAT_ID, post: 'm38_cat_post', lurk: 'm38_cat_lurk' }) ?? false;
    if (catSpawned) removers.push(() => host.marketCat?.({ op: 'remove', id: CAT_ID }));
  };

  /**
   * The trap's state (after the cutscene, its skip, or a load at cp_trap): the two door grunts in their stare down, the cat
   * springing from behind the tank to the door, Ginko by the boiler told to wait.
   */
  const setTrap = (): void => {
    if (trapSet) return;
    trapSet = true;
    spawnCat();
    if (host.spawnRivals) removers.push(host.spawnRivals(GRUNTS));
    if (!host.allyInfo?.()) spawnGinko({ anchor: 'm38_ginko', yaw: 0, order: 'wait' });
    else host.ally?.({ op: 'order', order: 'wait' });
    host.marketCat?.({ op: 'ambush', id: CAT_ID });
    // Two fish scraps for the cat, handed over now (the HUD's throw chip and its one-time hint come up when needed).
    host.lendThrowable?.(SCRAP);
    // A skipped cutscene (or a load after it) still springs the trap.
    if (!said.has(EV.trapSprung)) {
      said.add(EV.trapSprung);
      host.emit(EV.trapSprung, { skipped: true });
    }
    event(EV.trapClosed);
  };

  const setupSento = (): void => {
    teardown();
    ready = SENTO_ID;
    const cp = host.checkpointAnchor();
    if (done(M38.trap) && !done(M38.fight)) {
      // A load at cp_trap: the trap's actors back where play resumed.
      spawnGinko({ anchor: 'm38_ginko', yaw: 0, order: 'wait' });
      setTrap();
      return;
    }
    if (done(M38.fight) && !done(M38.escape)) {
      spawnGinko({ behind: 0.9 });
      return;
    }
    if (cp === 'm38_sump' && done(M38.escape)) {
      spawnGinko({ behind: 0.9 });
      return;
    }
    if (!done(M38.brief) || host.fresh) {
      spawnGinko({ anchor: 'm38_ginko_start' });
      return;
    }
    spawnGinko({ behind: 0.9 });
  };

  const setupDrains = (): void => {
    teardown();
    ready = DRAINS_ID;
    spawnGinko({ behind: 0.9 });
    // The chamber lights are off on the way home (a cached build may still hold them from an earlier run).
    talkLight(cur === M38.end);
  };

  /** The end talk's chamber lights (`TALK_LIGHT`) on or off; only while the drains are the region (the hook is its own). */
  let lightOn = false;
  const talkLight = (on: boolean): void => {
    if (host.region() !== DRAINS_ID) return;
    host.stageRegion?.({ light: on ? TALK_LIGHT : 0 });
    if (on && !lightOn)
      removers.push(() => {
        lightOn = false;
        if (host.region() === DRAINS_ID) host.stageRegion?.({ light: 0 });
      });
    lightOn = on;
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M38.changing:
        // Her commands are on from here (the HUD chip and the one-time hint name both buttons); her lines teach them.
        once(EV.commandHint, undefined, beat);
        if (!said.has('beat:2')) {
          said.add('beat:2');
          fire('beat:2', beat);
        }
        if (!said.has(EV.optionalGoal)) {
          said.add(EV.optionalGoal);
          host.emit(EV.optionalGoal);
          fire(`event:${EV.optionalGoal}`, beat);
        }
        break;
      case M38.boiler:
        if (!said.has('beat:3')) {
          said.add('beat:3');
          fire('beat:3', beat);
        }
        break;
      case M38.cat:
        if (ready === SENTO_ID) setTrap();
        once(EV.scrapHint, undefined, beat);
        break;
      case M38.fight:
        releaseGrunts();
        break;
      case M38.escape:
        // No fight line left over plays on the way out: the won line, then the escape's (beat 4).
        queue.dropBefore(DROP_ALL);
        host.ally?.({ op: 'order', order: 'follow' });
        once(EV.shieldFightWon, undefined, beat);
        if (!said.has('beat:4')) {
          said.add('beat:4');
          fire('beat:4', beat);
        }
        break;
      case M38.end:
        queue.clear();
        talkLight(true);
        if (!hurt) host.bus.emit('mission:event', { type: EV.optionalDone, data: { source: 'm38' } });
        break;
    }
  };

  /** The cat turned: the two door grunts stop holding and come for Haru (the shield fight). */
  const releaseGrunts = (): void => {
    if (gruntsFree || !trapSet) return;
    gruntsFree = true;
    for (const id of GRUNT_IDS) host.holdRival?.(id, 0);
    event(EV.gruntChase, undefined, queueBeat(M38.fight));
    event(EV.shieldFightStart, undefined, queueBeat(M38.fight));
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

  const detected = (): void => {
    const now = host.elapsed();
    if (now - lastCaught < CAUGHT_GAP) return;
    lastCaught = now;
    fire(`event:${EV.detected}`, beatNow());
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      const data = (e.data ?? {}) as { source?: string };
      if (e.type === 'detected' && data.source !== 'mission' && data.source !== 'm38') detected();
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('cutscene:start', (e) => {
      if (e.id !== TRAP_CUTSCENE) return;
      // Under the fade in: the cutscene's own Ginko takes the stage (the ally steps out, her pips kept), the cat lurks behind
      // the tank (it rises in the steam in shot 4).
      const a = host.allyInfo?.();
      if (a) pips = a.pips;
      host.ally?.({ op: 'remove' });
      spawnCat();
      once(EV.meetingStart);
    }),
    host.bus.on('cutscene:shot', (e) => {
      if (e.id !== TRAP_CUTSCENE || e.index !== 2 || said.has(EV.trapSprung)) return;
      said.add(EV.trapSprung);
      host.emit(EV.trapSprung, { skipped: false });
    }),
    host.bus.on('cutscene:end', (e) => {
      if (e.id !== TRAP_CUTSCENE) return;
      spawnGinko({ anchor: 'm38_ginko', yaw: 0, order: 'wait' });
      setTrap();
    }),
    host.bus.on('ally:command', (e) => {
      if (!e.ok) return;
      progressAt = host.elapsed();
      if (e.cmd === 'hold') event(e.order === 'wait' ? EV.allyWaiting : EV.allyFollowing, { order: e.order });
      else event(EV.ginkoDistract, { to: e.to, dist: e.dist });
    }),
    host.bus.on('ally:rattle', (e) => {
      if (e.phase !== 'start' || !(e.guards ?? []).length) return;
      event(EV.ginkoReady, { guards: e.guards });
      if ((e.guards ?? []).includes(ATTENDANT_ID)) event(EV.ginkoDistractAttendant, { at: e.at });
    }),
    host.bus.on('ally:state', (e) => {
      if (e.to === 'out') {
        event(EV.ginkoOut, { pips: e.pips });
        return;
      }
      if (e.from === 'back' && (e.to === 'follow' || e.to === 'wait')) event(EV.ginkoBack);
    }),
    host.bus.on('ally:call', (e) => {
      // Not the hand over's first steps (a region's arrival: her trail starts with the pipe's mouth); voiced only if she is
      // still stuck `CALL_HOLD` s on (a climb she cannot follow, not a step she catches up on at once).
      if (host.elapsed() - spawnedAt < CALL_QUIET) return;
      callAt = { t: host.elapsed(), at: [e.pos[0], e.pos[1], e.pos[2]] };
    }),
    host.bus.on('ally:hurt', (e) => {
      pips = e.pips;
      if (e.pips <= 0) return;
      if (!hurt) {
        hurt = true;
        host.keep?.(KEEP.hurt);
        registerDialogue(composeFinale(m38Dialogue, false));
      }
      host.bus.emit('mission:event', { type: EV.detected, data: { by: e.by, source: 'm38', escort: 'ginko' } });
      event(EV.ginkoHit, { pips: e.pips, by: e.by });
    }),
    host.bus.on('throw:event', (e) => {
      // Its line carries the fight's beat (the cat may start eating before it plays).
      if (e.phase === 'scrap' && cur === M38.cat) event(EV.scrapThrown, { at: e.at }, queueBeat(M38.fight));
    }),
    host.bus.on('ai:marketcat', (e) => {
      if (e.id !== CAT_ID || e.type !== 'eat' || done(M38.cat)) return;
      // It likes the fish more than the job: turned for good, it eats, then curls up by the firebox.
      host.marketCat?.({ op: 'turn', id: CAT_ID, post: 'm38_cat_rest', yaw: HALF_PI });
      progressAt = host.elapsed();
      // The grunts come at once (their "Two at the door" line leads), then the cat's line, both in the fight.
      releaseGrunts();
      event(EV.catTurned, undefined, queueBeat(M38.fight));
      if (cur === M38.cat) host.complete(M38.cat);
    }),
    host.bus.on('player:shield', (e) => {
      if (cur !== M38.fight) return;
      if (e.phase === 'up' || e.phase === 'block') once(EV.blockHint);
      if (e.phase === 'perfect') once(EV.perfectBlock);
    }),
    host.bus.on('rival:attack', (e) => {
      // A grunt's first wind up in the trap ends the stare downs of both (Haru struck first, before the cat was turned).
      if ((GRUNT_IDS as readonly string[]).includes(e.id) && trapSet && !gruntsFree && cur === M38.cat) releaseGrunts();
    }),
  ];

  /** Where the rat last moved from: half a metre away from it is progress. */
  let movedFrom: Vec3Tuple | null = null;

  const stepSento = (feet: Vec3Tuple): void => {
    const ginko = host.allyInfo?.() ?? null;
    const withHer = !!ginko && flat(ginko.pos, feet) < WITH_HER;
    // The tops line: up the towel, then on the locker tops (her lines).
    if (onTowel(feet) && !onTops(feet)) once(EV.towelClimb);
    if (onTops(feet)) once(EV.onTops);
    switch (cur) {
      case M38.changing:
        if (inHall(feet) && ginko && inHall(ginko.pos)) host.complete(M38.changing);
        break;
      case M38.hall:
        if (flat(feet, DOOR_HALL) < DOOR_RADIUS && withHer) host.complete(M38.hall);
        break;
      case M38.boiler:
        if (flat(feet, MEET) < MEET_RADIUS && Math.abs(feet[1] - MEET[1]) < 0.1 && ginko && inBoilerRoom(ginko.pos)) host.complete(M38.boiler);
        break;
      case M38.fight: {
        const gs = grunts();
        if (gs.length > 0 && gs.every((r) => !r.alive || r.mode === 'flee' || r.mode === 'gone')) host.complete(M38.fight);
        else if (ginko && gs.some((r) => r.alive && r.mode === 'hunt' && flat(r.pos, ginko.pos) < CHASE_NEAR)) once(EV.ginkoChased);
        break;
      }
      case M38.escape: {
        // Out of the door's gap into the hall (the escape starts in the boiler room).
        if (!inBoilerRoom(feet) && feet[0] < DOOR_HALL[0] + 0.3 && feet[1] > -0.2) once(EV.outDoor);
        const steam = ESCAPE_STEAM.some((v) => inSteam(feet, v));
        if (steam) {
          once(EV.steamCover);
          if (gruntNear()) once(EV.steamCoverGrunt);
        }
        // The drain's lines carry the outflow step's beat (the slide ends the escape step at once).
        if (flat(feet, SLIDE_HEAD) < SLIDE_NEAR && !said.has('beat:5')) {
          said.add('beat:5');
          fire('beat:5', queueBeat(M38.outflow));
        }
        if (inSump(feet)) host.complete(M38.escape);
        break;
      }
    }
    // The markers the script owns: the cat while it is out of its lurk spot.
    if (cur === M38.cat) {
      const cat = (host.marketCats?.() ?? []).find((c) => c.id === CAT_ID);
      host.setMarker(cat ? [cat.pos[0], cat.pos[1], cat.pos[2]] : null);
    }
  };

  const stepDrains = (feet: Vec3Tuple): void => {
    if (cur === M38.outflow) host.complete(M38.outflow);
    if (cur === M38.home) {
      const ginko = host.allyInfo?.() ?? null;
      const grate = host.anchor('entrance_grate');
      if (grate && flat(feet, grate) < GRATE_RADIUS && Math.abs(feet[1] - grate[1]) < 0.1 && ginko && flat(ginko.pos, feet) < WITH_HER) {
        // Its line ("The grate. Home is close.") opens the end talk (the composed finale).
        talkLight(true);
        host.emit(EV.grateReached);
        host.complete(M38.home);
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
      if (feet && (regionDirty || (region ?? null) !== ready)) {
        regionDirty = false;
        if (region === SENTO_ID) setupSento();
        else if (region === DRAINS_ID) setupDrains();
        else {
          // The outflow pipe (the connector): Ginko comes down it behind Haru.
          teardown();
          ready = region ?? null;
          if (region) {
            spawnedAt = host.elapsed();
            host.ally?.({ op: 'spawn', behind: 0.7, pips, commands: true, order: 'follow' });
          }
        }
      }
      if (feet) {
        if (!movedFrom || flat(feet, movedFrom) > MOVED || Math.abs(feet[1] - movedFrom[1]) > MOVED) {
          movedFrom = [...feet];
          progressAt = now;
        }
        if (ready === SENTO_ID) stepSento(feet);
        else if (ready === DRAINS_ID) stepDrains(feet);
      }
      if (callAt) {
        const g = host.allyInfo?.();
        if (!g || g.ally !== 'blocked') callAt = null;
        else if (now - callAt.t >= CALL_HOLD) {
          event(EV.ginkoCall, { at: callAt.at });
          callAt = null;
        }
      }
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy) {
        if (now - progressAt > IDLE_NUDGE && !idleFired.has('nudge')) {
          idleFired.add('nudge');
          fire(`idle:${IDLE_NUDGE}`, beatNow());
        } else if (now - progressAt > IDLE_BARK && !idleFired.has('bark')) {
          idleFired.add('bark');
          fire(`idle:${IDLE_BARK}`, beatNow());
        }
      }
    },
    dispose(): void {
      for (const off of offs) off();
      queue.clear();
      teardown();
    },
  };
}
