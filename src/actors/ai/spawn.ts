import type { Vec3Tuple } from '../../core/events';
import { HUMAN_VARIANTS, type HumanVariantId } from '../human/params';
import type { ArchetypeTuning } from './tuning';
import type { RoutePoint } from './brain';
import type { GuardSeat } from './guard';
import { workSeconds, type WorkKind, type WorkSpec } from './humanWork';
import { BRAIN } from './brain';

/**
 * Spawn data for one AI human (TECH.md `MissionDef.actors`, `BuiltRegion.actors`). Names are region anchor names, so a
 * mission or a region only lists where its guards stand and walk; the runtime resolves them when the region is live.
 */
export interface HumanSpawn {
  /** P3-010: a human (the default); `camera` is a `CameraSpawn`. */
  kind?: 'human';
  /** Unique in the region or mission: events (`ai:state`), `region('aiState')` and the autopilot name the guard by it. */
  id: string;
  /** Which human: body, step sound and the AI archetype (`HumanVariant.archetype`). */
  archetype: HumanVariantId;
  /** Anchor to start on (default: the first route point, else it must be given). */
  at?: string;
  /** Patrol route: anchor names, or an anchor with a wait, a look around flag and a facing. Empty: stands at `at`. */
  route?: Array<string | { anchor: string; wait?: number; look?: boolean; yaw?: number; idle?: RoutePoint['idle']; work?: RouteWork }>;
  /** `pingpong` (default) walks back along the route, `loop` wraps to the first point. */
  mode?: 'loop' | 'pingpong';
  /** Overrides of the archetype's senses (a more alert cook, a deaf jogger) and of the walking speed. */
  overrides?: Partial<ArchetypeTuning> & { walkSpeed?: number };
  /**
   * P2-020: he carries a flashlight in his right hand (a real spot light that lights the floor and the rat, and extends his
   * vision along the beam). `true` takes the defaults; Mori's own torch is part of his body, only the light is added.
   */
  flashlight?: boolean | { pitch?: number; intensity?: number; angle?: number; range?: number };
  /**
   * P2-020: a bicycle patrol. He rides `lane` (anchor names or points, first and last off stage) once every `period` s
   * (lap 0 starts `offset` s after the spawn), rings the bell before he enters, and while riding sees with the
   * `officer_bike` senses plus the headlight. Not calm: brakes, steps off and goes on as a normal human (his home is beside
   * the bike); back there and calm, he gets on and rides on.
   */
  bike?: { lane: Array<string | Vec3Tuple>; period: number; offset?: number; speed?: number };
  /**
   * P2-025: a street sweeper hosing the floor ahead of him (`human/hoseJet.ts`): the drawn jet from his nozzle and the stream
   * he reports (`GuardInfo.hose`), on while he works (idle, patrol, suspicious, return). A mission turns the stream into a
   * water flow zone.
   */
  hose?: boolean;
  /** P2-034: nothing in his hands (the night cook drinking at the counter has put his mop away). */
  bareHands?: boolean;
  /**
   * P3-011: a seat he sits on while calm at home (`GuardSeat`): `at` an anchor (its position is the seat's spot on the floor,
   * its yaw where he faces) or a point and a yaw, the stool and counter heights. `count: true` makes him count money there (the
   * bagman: eyes on the cash, a seeded glance up now and then, `glance.ts`). Without a route he sits where he spawns.
   */
  seat?: { at: string | { pos: Vec3Tuple; yaw: number }; seat: number; counter: number; footZ?: number; handZ?: number; count?: boolean };
  /**
   * P3-011: an ambient walker (default: the variant's `ambient`, the pachinko customer): he walks his route and sits, but has
   * no perception and no hearing, no HUD eye, no cone, no barks; spills and shouts do not call him. Automatic doors open for him.
   */
  ambient?: boolean;
  /** P7-305: a cutscene's staged human (held in an act, never seeking the rat): he draws no sight cone on the floor. */
  staged?: boolean;
  /**
   * P6-038: a cleanup crew man (the morning after the typhoon, `systems/morning.ts`): he works his route, sees a rat (his senses
   * run, the meter fills) and never leaves his work for it: no suspicion, no chase, no attack. The only catch is a rat that runs
   * into his feet (`GUARD_FOOT_CATCH`, a sneak or a stand is safe). No HUD eye, no cone, no barks (like an `ambient` walker).
   */
  crew?: boolean;
  /**
   * P3-034: a catwalk he never leaves (anchor names or points, in order): his paths run along this line instead of the
   * region's navmesh (M18's maintenance worker on the arcade roof walkway, `LaneNav`).
   */
  walkway?: Array<string | Vec3Tuple>;
  /**
   * P4-015: a sleeper (a bather dozing on the changing room bench or in the bath, `sleeper.ts`): he sits at `at` (its position the
   * floor spot under his hips, its yaw where he faces) on a seat `seat` m high with his feet `footZ` m ahead, asleep. He hears through
   * the wake meter, snores, and once woken looks round from the seat, shouts if he sees the rat and calls the attendant. His hands are
   * empty. No route.
   */
  sleep?: { seat: number; footZ?: number };
  /** P4-014: something carried in his left hand (`HumanModelOptions.carry`: the dogcatcher with the kittens' basket). */
  carry?: 'basket';
  /**
   * P4-013: a man Haru tails (GAME.md "Chapter 3 systems", Tail a human; `systems/tail.ts`): he walks his `route` once from the
   * first point to the last (no waits), stops and looks back on his seeded schedule (every 15 to 25 s, a 1 s tell first), stands
   * at the last point and emits `tail:end`. The region runtime's tail meter follows him. `handover` (M27: the back alley to the
   * rooftops street) is where he goes on: `tail:end` carries it, the meter waits (paused) and a mission spawns him there with
   * `tail` again. `lookBack` overrides the schedule's numbers (s), `seed` its seed (default his id).
   */
  tail?: TailSpec;
  /**
   * P5-019: whose barks he speaks: `as` a bark archetype other than his variant's (the koban's officers: `officer_shift`, the
   * desk sitter `officer_sleepy`), `chapter` the chapter bank to use first (2: the CH2 officer lines) instead of the mission's.
   */
  bark?: { as?: string; chapter?: number };
  /**
   * P6-047: seconds an alert man stands in front of a rat he sees but cannot reach (up on a counter, past a wall) before he
   * gives it up and goes back to his route (`BrainConfig.reachGiveUp`). Missing: he stands there while he sees it (the raid
   * men set it, `src/systems/raid.ts`).
   */
  reachGiveUp?: number;
}

/** P4-013: see `HumanSpawn.tail`. */
export interface TailSpec {
  handover?: { region: string; anchor: string };
  lookBack?: { min?: number; max?: number; tell?: number; look?: number };
  seed?: string;
}

/**
 * P3-012: a job at a route point (`humanWork.ts`): `bait` (the exterminator lays a bait box and sprays it, facing the point's
 * yaw) or `lamp` (the maintenance worker looks up at the lamp `at`, an anchor name or a point). The point's wait is made long
 * enough for the job.
 */
export type RouteWork = WorkKind | { kind: WorkKind; at?: string | Vec3Tuple };

/**
 * P3-010: a fixed CCTV camera (`cctvCamera.ts`, GAME.md "Chapter 2 systems"). `at` is the pan joint on its wall bracket: an
 * anchor (its y is the lens height, its yaw the base heading, out of the wall) or a point and a yaw. The cable runs down the
 * wall behind it and along the floor to one side (`cable.side` +1 its left, -1 its right, `run` m long), where the rat gnaws it.
 * `passed` is a zone past it: the rat reaching it while the camera never went alert emits `camera_passed`.
 */
export interface CameraSpawn {
  kind: 'camera';
  id: string;
  at: string | { pos: Vec3Tuple; yaw: number };
  /** Floor height under the camera (default 0). */
  floorY?: number;
  /** Sweep amplitude each side (degrees, default 45), full cycle (s, default 8), rest at each end (s), and the sweep clock at spawn (s). */
  sweepDeg?: number;
  period?: number;
  dwell?: number;
  phase?: number;
  /** Lens to wall distance (m, default 0.2). */
  wallGap?: number;
  cable?: { side?: 1 | -1; run?: number; time?: number };
  passed?: { at: string | Vec3Tuple; radius?: number };
  /** Overrides of the `cctv` senses (range, cone, fill rate). */
  overrides?: Partial<ArchetypeTuning>;
  /**
   * P3-030: spawned already cut (the rat gnawed its cable earlier in the run, before a checkpoint restart): LED dark, cable
   * cut, no cone and no gnawable; it raises no events.
   */
  cut?: boolean;
  /**
   * P5-017: the gnawable id of a shared feed cable (the koban camera room's): gnawing it through turns this camera off too
   * (reason `feed`), whatever its own cable. Cameras that share a feed all go dark together.
   */
  feed?: string;
  /**
   * P5-019: false draws it without shadow map shadows (its parts cast none: a small camera high on a wall). The koban's four
   * cameras: their shadow draws put the hall view over its 250 draw calls once the staff walk it.
   */
  shadows?: boolean;
}

/**
 * P4-006: a crow (`actors/crow`, owned by the region runtime's `CrowSystem`, not the guards). A rooftop crow circles over
 * `circle.at` (an anchor or a roof point; its y is the roof) by day and roosts at `roost` at night; a perched NPC (`npc`,
 * Karasu) stands at its anchor and idles, never hunting.
 */
export interface CrowSpawn {
  kind: 'crow';
  id: string;
  /** `crow` (default) or `karasu` (bigger, a silver leg ring, a bottle cap necklace). */
  look?: 'crow' | 'karasu';
  /** The circle: centre on the roof, radius (m, default 4), height over the roof (m, 6 to 10, default 7.6), turn direction, start angle (deg). */
  circle?: { at: string | Vec3Tuple; radius?: number; height?: number; dir?: 1 | -1; phaseDeg?: number };
  /** Its night perch (an anchor or a point and a yaw; default the circle's centre 1 m up). */
  roost?: string | { pos: Vec3Tuple; yaw: number };
  /** A perched NPC (Karasu): where it stands (its feet on the perch) and faces. */
  npc?: { at: string | { pos: Vec3Tuple; yaw: number } };
}

/**
 * P5-025: Gonzo the boss (`actors/boss`, owned by the region runtime's boss host): where he stands (an anchor or a point and a
 * yaw) and whether his fight is on (the boss bar, the soft lock). One at a time; a second spawn replaces him.
 */
export interface GonzoSpawn {
  kind: 'gonzo';
  id: string;
  at: string | { pos: Vec3Tuple; yaw: number };
  fight?: boolean;
}

/** Anything a region or a mission spawns as an actor: a human (the default), a camera (guard system), a crow (crow system) or Gonzo (boss host). */
/** P6-028: Shiro the boss (the wet coat, the roof's fight), owned by `BossHost`. */
export interface ShiroBossSpawn {
  kind: 'shiro_boss';
  id: string;
  at: string | { pos: Vec3Tuple; yaw: number };
  fight?: boolean;
}

export type ActorSpawn = HumanSpawn | CameraSpawn | CrowSpawn | GonzoSpawn | ShiroBossSpawn;

export const isCameraSpawn = (s: ActorSpawn): s is CameraSpawn => s.kind === 'camera';
export const isCrowSpawn = (s: ActorSpawn): s is CrowSpawn => s.kind === 'crow';
export const isGonzoSpawn = (s: ActorSpawn): s is GonzoSpawn => s.kind === 'gonzo';
export const isShiroBossSpawn = (s: ActorSpawn): s is ShiroBossSpawn => s.kind === 'shiro_boss';
export const isHumanSpawn = (s: ActorSpawn): s is HumanSpawn => s.kind === undefined || s.kind === 'human';

/** A camera spawn with its anchors turned into positions. */
export interface ResolvedCamera {
  id: string;
  /** Pan joint (world). */
  pos: Vec3Tuple;
  baseYaw: number;
  floorY: number;
  sweepDeg: number;
  period: number;
  dwell: number;
  phase: number;
  wallGap: number;
  cable: { side: 1 | -1; run: number; time: number };
  passed: { at: Vec3Tuple; radius: number } | null;
  overrides: Partial<ArchetypeTuning>;
  /** P3-030: spawned already cut. */
  cut: boolean;
  /** P5-017: the shared feed cable's gnawable id (left out: none). */
  feed?: string;
  /** P5-019: false: no shadow map shadows (see `CameraSpawn.shadows`). */
  shadows?: boolean;
}

export function resolveCamera(spec: CameraSpawn, anchor: AnchorLookup, defaults: { sweepDeg: number; period: number; dwell: number; wallGap: number; gnawTime: number; passRadius: number }): { camera: ResolvedCamera | null; missing: string[] } {
  const missing: string[] = [];
  const at = typeof spec.at === 'string' ? anchor(spec.at) : spec.at;
  if (!at) missing.push(spec.at as string);
  let passed: ResolvedCamera['passed'] = null;
  if (spec.passed) {
    const p = typeof spec.passed.at === 'string' ? (anchor(spec.passed.at)?.pos ?? null) : spec.passed.at;
    if (!p) missing.push(spec.passed.at as string);
    else passed = { at: [p[0], p[1], p[2]], radius: spec.passed.radius ?? defaults.passRadius };
  }
  if (!at || missing.length > 0) return { camera: null, missing };
  return {
    camera: {
      id: spec.id,
      pos: [at.pos[0], at.pos[1], at.pos[2]],
      baseYaw: at.yaw,
      floorY: spec.floorY ?? 0,
      sweepDeg: spec.sweepDeg ?? defaults.sweepDeg,
      period: spec.period ?? defaults.period,
      dwell: spec.dwell ?? defaults.dwell,
      phase: spec.phase ?? 0,
      wallGap: spec.wallGap ?? defaults.wallGap,
      cable: { side: spec.cable?.side ?? 1, run: spec.cable?.run ?? 0.5, time: spec.cable?.time ?? defaults.gnawTime },
      passed,
      overrides: spec.overrides ?? {},
      cut: spec.cut === true,
      ...(spec.feed ? { feed: spec.feed } : {}),
      ...(spec.shadows === false ? { shadows: false } : {}),
    },
    missing,
  };
}

/** A spawn with its anchors turned into positions. */
export interface ResolvedSpawn {
  id: string;
  archetype: HumanVariantId;
  pos: Vec3Tuple;
  yaw: number;
  route: RoutePoint[];
  mode: 'loop' | 'pingpong';
  overrides: NonNullable<HumanSpawn['overrides']>;
  flashlight?: HumanSpawn['flashlight'];
  bike?: { lane: Vec3Tuple[]; period: number; offset?: number; speed?: number };
  hose?: boolean;
  bareHands?: boolean;
  /** P3-011: his seat with its anchor resolved, and whether he is an ambient walker. */
  seat?: GuardSeat;
  ambient?: boolean;
  /** P3-034: his catwalk's points (resolved), when he has one. */
  walkway?: Vec3Tuple[];
  /** P4-015: asleep on a seat (see `HumanSpawn.sleep`). */
  sleep?: { seat: number; footZ: number };
  /** P4-014: carried in his left hand. */
  carry?: 'basket';
  /** P4-013: a man Haru tails (see `HumanSpawn.tail`). */
  tail?: TailSpec;
  /** P5-019: his bark archetype and chapter (see `HumanSpawn.bark`). */
  bark?: { as?: string; chapter?: number };
  /** P6-047: see `HumanSpawn.reachGiveUp`. */
  reachGiveUp?: number;
  /** P6-038: see `HumanSpawn.crew`. */
  crew?: boolean;
  /** P7-305: a cutscene's staged human: no sight cone. */
  staged?: boolean;
}

export type AnchorLookup = (name: string) => { pos: Vec3Tuple; yaw: number } | null;

/** Looks every anchor up; returns null (and the missing names) when one does not exist in the current region. */
export function resolveSpawn(spec: HumanSpawn, anchor: AnchorLookup): { spawn: ResolvedSpawn | null; missing: string[] } {
  const missing: string[] = [];
  const get = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = anchor(name);
    if (!a) missing.push(name);
    return a;
  };
  const route: RoutePoint[] = [];
  for (const r of spec.route ?? []) {
    const name = typeof r === 'string' ? r : r.anchor;
    const a = get(name);
    if (!a) continue;
    if (typeof r === 'string') {
      route.push({ pos: a.pos });
      continue;
    }
    // P3-012: a job here, its lamp anchor resolved, the wait long enough for it.
    let work: WorkSpec | undefined;
    if (r.work) {
      const w = typeof r.work === 'string' ? { kind: r.work } : r.work;
      const at = typeof w.at === 'string' ? get(w.at)?.pos : w.at;
      work = { kind: w.kind, ...(at ? { at: [at[0], at[1], at[2]] as Vec3Tuple } : {}) };
    }
    const wait = work ? Math.max(r.wait ?? BRAIN.defaultWait, workSeconds(work.kind) + 0.4) : r.wait;
    route.push({ pos: a.pos, ...(wait !== undefined ? { wait } : {}), ...(r.look !== undefined ? { look: r.look } : {}), ...(r.yaw !== undefined ? { yaw: r.yaw } : {}), ...(r.idle ? { idle: r.idle } : {}), ...(work ? { work } : {}) });
  }
  // A bike lane: anchor names or world points.
  const lane: Vec3Tuple[] = [];
  for (const p of spec.bike?.lane ?? []) {
    if (typeof p !== 'string') lane.push([p[0], p[1], p[2]]);
    else {
      const a = get(p);
      if (a) lane.push(a.pos);
    }
  }
  if (spec.bike && lane.length < 2) missing.push('(bike lane needs two points)');
  // P3-034: a catwalk: anchor names or world points.
  const walkway: Vec3Tuple[] = [];
  for (const p of spec.walkway ?? []) {
    if (typeof p !== 'string') walkway.push([p[0], p[1], p[2]]);
    else {
      const a = get(p);
      if (a) walkway.push(a.pos);
    }
  }
  if (spec.walkway && walkway.length < 2) missing.push('(a walkway needs two points)');
  // A bike patrol starts at the head of his lane (off stage) unless told otherwise.
  const startName = spec.at ?? (typeof spec.route?.[0] === 'string' ? spec.route[0] : spec.route?.[0]?.anchor);
  const start = startName ? get(startName) : spec.bike && lane[0] ? { pos: lane[0], yaw: 0 } : null;
  if (!startName && !spec.bike) missing.push('(no start anchor)');
  // P3-011: the seat's anchor.
  let seat: GuardSeat | undefined;
  if (spec.seat) {
    const at = typeof spec.seat.at === 'string' ? get(spec.seat.at) : spec.seat.at;
    if (at) {
      const z = spec.seat;
      seat = {
        pos: [at.pos[0], at.pos[1], at.pos[2]],
        yaw: at.yaw,
        seat: z.seat,
        counter: z.counter,
        ...(z.footZ !== undefined ? { footZ: z.footZ } : {}),
        ...(z.handZ !== undefined ? { handZ: z.handZ } : {}),
        ...(z.count ? { count: true } : {}),
      };
    }
  }
  const ambient = spec.ambient ?? HUMAN_VARIANTS[spec.archetype]?.ambient ?? false;
  if (!start || missing.length > 0) return { spawn: null, missing };
  return {
    spawn: {
      id: spec.id,
      archetype: spec.archetype,
      pos: start.pos,
      yaw: start.yaw,
      route,
      mode: spec.mode ?? 'pingpong',
      overrides: spec.overrides ?? {},
      ...(spec.flashlight ? { flashlight: spec.flashlight } : {}),
      ...(spec.bike ? { bike: { lane, period: spec.bike.period, ...(spec.bike.offset !== undefined ? { offset: spec.bike.offset } : {}), ...(spec.bike.speed !== undefined ? { speed: spec.bike.speed } : {}) } } : {}),
      ...(spec.hose ? { hose: true } : {}),
      // P4-015: a sleeper's hands are empty (a bather put his pail down).
      ...(spec.bareHands || spec.sleep ? { bareHands: true } : {}),
      ...(seat ? { seat } : {}),
      ...(ambient ? { ambient: true } : {}),
      ...(walkway.length >= 2 ? { walkway } : {}),
      ...(spec.sleep ? { sleep: { seat: spec.sleep.seat, footZ: spec.sleep.footZ ?? 0.4 } } : {}),
      ...(spec.carry ? { carry: spec.carry } : {}),
      ...(spec.tail ? { tail: spec.tail } : {}),
      ...(spec.bark ? { bark: { ...spec.bark } } : {}),
      ...(spec.reachGiveUp !== undefined ? { reachGiveUp: spec.reachGiveUp } : {}),
      ...(spec.crew ? { crew: true } : {}),
      ...(spec.staged ? { staged: true } : {}),
    },
    missing,
  };
}
