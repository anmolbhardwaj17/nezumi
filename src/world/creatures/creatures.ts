/**
 * Small creatures (P2B-028, the Chapter 1 slice of P7-084): moths circling the lamps and cockroaches on the floor. Pure
 * logic only (no three.js): the moth orbits, the cockroach state machine, the floor footprint of a region's colliders and
 * the preset caps. `creatureSet.ts` draws them.
 *
 * Cosmetic life with no gameplay effect: nothing here makes a collider, a light, a nav source or a noise event. The only
 * thing a creature hands the game is a sound request (`CreatureSound`, played by the region runtime as `sfx:play` at a
 * very low gain). The human navmesh, perception, hearing, cats and the light gem never import this module
 * (creatures.test.ts greps for it).
 */

export type V3 = [number, number, number];
export type XZ = [number, number];

// ---- Tuning ------------------------------------------------------------------------------------------------------------

/** A cockroach scatters when the rat (or a guard's feet, or a carried light's pool) comes within this range (m). */
export const SCATTER_RANGE = 0.4;
/** Only a threat on about the same floor counts (vertical distance, m). */
export const SCATTER_DY = 0.3;
/** Run speed of a scatter burst (m/s), its hard cap, and the burst's acceleration (m/s^2). */
export const SCATTER_SPEED = 0.85;
export const SCATTER_MAX_SPEED = 1.0;
export const SCATTER_ACCEL = 12;
/** A scatter ends once every threat is this far away, after this far run or after this long (m, m, s). */
export const SCATTER_CLEAR = 0.85;
export const SCATTER_MAX_RUN = 1.2;
export const SCATTER_MAX_TIME = 2.0;
/** Reduced motion: no burst, a calm walk away. */
export const SCATTER_SPEED_REDUCED = 0.22;
export const SCATTER_ACCEL_REDUCED = 1.5;
/** Wander walk speed range (m/s) and the share reduced motion keeps. */
export const WALK_SPEED: readonly [number, number] = [0.08, 0.14];
export const REDUCED_WALK = 0.6;
/** How far from its home a cockroach wanders (m). */
export const WANDER_RADIUS = 0.35;
/** Body radius kept clear of every collider footprint and the zone's edge (m). */
export const ROACH_RADIUS = 0.018;
/** Floor band a collider must reach into to block a cockroach (m over the floor). */
export const FOOT_BAND: readonly [number, number] = [0.004, 0.04];
/** Simulation sub-step (s): a scatter at full speed moves at most 1.7 cm per sub-step. */
export const ROACH_SUBSTEP = 1 / 60;

/** Share of the authored creatures each preset draws (the brief: High 100, Medium 60, Low 20 percent). */
export const CREATURE_SHARE = { low: 0.2, medium: 0.6, high: 1 } as const;

/** How many of `n` authored creatures a preset share draws (at least one while the share is above 0). */
export function creatureCount(n: number, share: number): number {
  if (n <= 0 || share <= 0) return 0;
  return Math.min(n, Math.max(1, Math.round(n * Math.min(1, share))));
}

// ---- Seeded numbers (no Math.random) -----------------------------------------------------------------------------------

/** A 32 bit FNV-1a hash of a string. */
export function creatureSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A seeded 0..1 number from a seed and a slot. */
export function hash01(seed: number, slot: number): number {
  let x = (seed ^ Math.imul(slot + 1, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** mulberry32 step: returns [value 0..1, next state]. */
export function nextRand(state: number): [number, number] {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}

// ---- Moths -------------------------------------------------------------------------------------------------------------

/** A swarm of moths round one lamp. */
export interface MothSwarmSpec {
  id: string;
  /** The bulb (world m). The swarm circles a point a little under it. */
  at: V3;
  /** Outer orbit radius (m, default 0.3). */
  radius?: number;
  /** Moths at High (6 to 10). */
  count: number;
  /** A box the moths stay in (world m): keeps them out of a shade, a wall or a bench top. */
  min?: V3;
  max?: V3;
  /** Wingspan (m, default 0.035). */
  size?: number;
  /** Colour of a moth lit by this lamp (sRGB hex, default a pale warm white). */
  lit?: number;
}

export const MOTH_RADIUS = 0.3;
export const MOTH_SIZE = 0.035;
/** Brightness far from the bulb (a dim silhouette) and the distance over which it fades from full (m). */
export const MOTH_DIM = 0.12;
export const MOTH_FADE: readonly [number, number] = [0.06, 0.5];

/** A moth's brightness 0..1 from its distance to the bulb: full on the lamp, dim away from it. */
export function mothBrightness(d: number): number {
  const u = Math.min(1, Math.max(0, 1 - (d - (MOTH_FADE[0] as number)) / ((MOTH_FADE[1] as number) - (MOTH_FADE[0] as number))));
  return MOTH_DIM + (1 - MOTH_DIM) * u * u;
}

export interface MothPose {
  pos: V3;
  /** Wing phase (rad): the flap. */
  flap: number;
  /** Screen roll of the sprite (rad). */
  roll: number;
  bright: number;
}

/**
 * Where moth `i` of a swarm is at time `t` (s): an orbit in its own tilted plane with a breathing radius (darts in to the
 * bulb and out), a bob and a wobble (the noise), clamped into the swarm's box. Pure and deterministic per swarm id.
 * Reduced motion halves the orbit and flap rates.
 */
export function mothAt(s: MothSwarmSpec, i: number, t: number, reduced = false): MothPose {
  const seed = creatureSeed(s.id);
  const h = (k: number): number => hash01(seed, i * 16 + k);
  const R = s.radius ?? MOTH_RADIUS;
  const slow = reduced ? 0.5 : 1;
  const dir = h(2) < 0.5 ? -1 : 1;
  const w = (1.6 + 2.2 * h(1)) * dir * slow;
  const a = w * t + 2 * Math.PI * h(0);
  // The radius breathes: a slow pulse that brings the moth in close to the bulb now and then, and two wobble terms.
  const pulse = 0.5 + 0.5 * Math.sin(t * (0.7 + 0.6 * h(3)) * slow + 2 * Math.PI * h(4));
  const wob = 0.18 * Math.sin(t * (3.1 + 2.0 * h(5)) * slow + 6.28 * h(6)) + 0.1 * Math.sin(t * (7.3 + 3.0 * h(7)) * slow + 6.28 * h(8));
  const r = R * (0.3 + 0.7 * (0.35 + 0.65 * h(9)) * (0.45 + 0.55 * pulse)) * (1 + wob);
  const bob = 0.05 * Math.sin(t * (4.3 + 2.5 * h(10)) * slow + 6.28 * h(11)) + 0.03 * Math.sin(t * (9.1 + 3 * h(12)) * slow);
  // The orbit plane: tilted by 0.25 to 0.8 rad about a seeded horizontal axis.
  const tilt = 0.25 + 0.55 * h(13);
  const ax = 2 * Math.PI * h(14);
  const lx = r * Math.cos(a);
  const lz = r * Math.sin(a);
  // Rotate (lx, 0, lz) about the axis (cos ax, 0, sin ax) by tilt: the out of axis part lifts.
  const ux = Math.cos(ax);
  const uz = Math.sin(ax);
  const along = lx * ux + lz * uz;
  const px = along * ux;
  const pz = along * uz;
  const qx = lx - px;
  const qz = lz - pz;
  const c = Math.cos(tilt);
  const sn = Math.sin(tilt);
  // The part across the axis turns up out of the plane (axis x it).
  const x = px + qx * c;
  const z = pz + qz * c;
  const y = (uz * qx - ux * qz) * sn;
  const cx = s.at[0];
  const cy = s.at[1] - 0.04;
  const cz = s.at[2];
  const pos: V3 = [cx + x, cy + y + bob, cz + z];
  if (s.min && s.max) {
    for (let k = 0; k < 3; k++) {
      const lo = s.min[k] as number;
      const hi = s.max[k] as number;
      let v = pos[k] as number;
      // Fold back in (a moth bounces off the box rather than sliding along it).
      if (v > hi) v = Math.max(lo, hi - (v - hi));
      if (v < lo) v = Math.min(hi, lo + (lo - v));
      pos[k] = v;
    }
  }
  const d = Math.hypot(pos[0] - s.at[0], pos[1] - s.at[1], pos[2] - s.at[2]);
  return { pos, flap: t * (2 * Math.PI) * (14 + 8 * h(15)) * (reduced ? 0.6 : 1), roll: a * 0.5 + h(12) * 6.28, bright: mothBrightness(d) };
}

// ---- The floor footprint ------------------------------------------------------------------------------------------------

/** A blocked shape on the floor: an oriented rectangle (centre, half sizes, yaw) or a circle. */
export type Footprint = { kind: 'rect'; c: XZ; h: XZ; yaw: number } | { kind: 'circle'; c: XZ; r: number };

/** The collider shapes the footprint reads (a structural subset of `ColliderDesc`, so this file needs no physics import). */
export type FootCollider =
  | { shape: 'box'; pos: V3; half: V3; yaw?: number; rot?: [number, number, number, number]; sensor?: boolean; group?: string }
  | { shape: 'cylinder'; pos: V3; halfHeight: number; radius: number; rot?: [number, number, number, number]; sensor?: boolean; group?: string }
  | { shape: 'convex'; points: number[]; sensor?: boolean; group?: string }
  | { shape: 'trimesh'; vertices: number[]; indices: number[]; sensor?: boolean; group?: string };

function rotate(q: [number, number, number, number], v: V3): V3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

function aabbFootprint(pts: V3[], y0: number, y1: number): Footprint | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pts) {
    lo = Math.min(lo, p[1]);
    hi = Math.max(hi, p[1]);
  }
  if (hi < y0 || lo > y1) return null;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    z0 = Math.min(z0, p[2]);
    z1 = Math.max(z1, p[2]);
  }
  return { kind: 'rect', c: [(x0 + x1) / 2, (z0 + z1) / 2], h: [(x1 - x0) / 2, (z1 - z0) / 2], yaw: 0 };
}

const isUpright = (q?: [number, number, number, number]): boolean => !q || (Math.abs(q[0]) < 1e-4 && Math.abs(q[2]) < 1e-4);

/**
 * What blocks a cockroach on a floor at height `floorY`: every solid collider (not a sensor, trigger or squeeze block) that
 * reaches into the band just over that floor (`FOOT_BAND`), as a rectangle or circle on the floor plane. A tilted box or
 * cylinder, a hull or a mesh blocks its whole bounding rectangle (conservative).
 */
export function floorFootprint(colliders: readonly FootCollider[], floorY: number): Footprint[] {
  const y0 = floorY + (FOOT_BAND[0] as number);
  const y1 = floorY + (FOOT_BAND[1] as number);
  const out: Footprint[] = [];
  for (const c of colliders) {
    if (c.sensor || c.group === 'trigger' || c.group === 'bulkyBlock') continue;
    if (c.shape === 'box') {
      if (isUpright(c.rot)) {
        if (c.pos[1] + c.half[1] < y0 || c.pos[1] - c.half[1] > y1) continue;
        const yaw = c.rot ? 2 * Math.atan2(c.rot[1], c.rot[3]) : (c.yaw ?? 0);
        out.push({ kind: 'rect', c: [c.pos[0], c.pos[2]], h: [c.half[0], c.half[2]], yaw });
      } else {
        const pts: V3[] = [];
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          const r = rotate(c.rot as [number, number, number, number], [sx * c.half[0], sy * c.half[1], sz * c.half[2]]);
          pts.push([c.pos[0] + r[0], c.pos[1] + r[1], c.pos[2] + r[2]]);
        }
        const f = aabbFootprint(pts, y0, y1);
        if (f) out.push(f);
      }
    } else if (c.shape === 'cylinder') {
      if (isUpright(c.rot)) {
        if (c.pos[1] + c.halfHeight < y0 || c.pos[1] - c.halfHeight > y1) continue;
        out.push({ kind: 'circle', c: [c.pos[0], c.pos[2]], r: c.radius });
      } else {
        const pts: V3[] = [];
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          const r = rotate(c.rot as [number, number, number, number], [sx * c.radius, sy * c.halfHeight, sz * c.radius]);
          pts.push([c.pos[0] + r[0], c.pos[1] + r[1], c.pos[2] + r[2]]);
        }
        const f = aabbFootprint(pts, y0, y1);
        if (f) out.push(f);
      }
    } else if (c.shape === 'convex') {
      const pts: V3[] = [];
      for (let i = 0; i + 2 < c.points.length; i += 3) pts.push([c.points[i] as number, c.points[i + 1] as number, c.points[i + 2] as number]);
      const f = aabbFootprint(pts, y0, y1);
      if (f) out.push(f);
    } else {
      // A mesh: only the triangles that reach into the band, as one rectangle.
      const pts: V3[] = [];
      for (let i = 0; i + 2 < c.indices.length; i += 3) {
        const tri: V3[] = [];
        for (let k = 0; k < 3; k++) {
          const j = (c.indices[i + k] as number) * 3;
          tri.push([c.vertices[j] as number, c.vertices[j + 1] as number, c.vertices[j + 2] as number]);
        }
        const lo = Math.min(...tri.map((p) => p[1]));
        const hi = Math.max(...tri.map((p) => p[1]));
        if (hi >= y0 && lo <= y1) pts.push(...tri);
      }
      if (pts.length > 0) {
        const f = aabbFootprint(pts.map((p) => [p[0], (y0 + y1) / 2, p[2]] as V3), y0, y1);
        if (f) out.push(f);
      }
    }
  }
  return out;
}

/** True when a body of radius `r` at (x, z) overlaps a footprint. */
export function footprintHit(f: Footprint, x: number, z: number, r: number): boolean {
  if (f.kind === 'circle') return Math.hypot(x - f.c[0], z - f.c[1]) < f.r + r;
  const dx = x - f.c[0];
  const dz = z - f.c[1];
  // Into the box's frame (three's yaw: local x turns toward -z).
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  const lx = c * dx - s * dz;
  const lz = s * dx + c * dz;
  const qx = Math.max(0, Math.abs(lx) - f.h[0]);
  const qz = Math.max(0, Math.abs(lz) - f.h[1]);
  return (qx === 0 && qz === 0) || qx * qx + qz * qz < r * r;
}

// ---- Cockroaches -------------------------------------------------------------------------------------------------------

/** A floor patch some cockroaches live on: one floor height, a rectangle, the dark spots they gather back to. */
export interface RoachZoneSpec {
  id: string;
  /** The floor's height (m). They never leave it: no climbing. */
  y: number;
  min: XZ;
  max: XZ;
  /** Cockroaches at High (the brief: 6 a region, split across its zones). */
  count: number;
  /** Dark spots along walls and under things where they rest and gather back to. */
  homes: XZ[];
  /** Extra places to keep off (a glue trap, a drain grate): circles on the floor. */
  avoid?: Array<{ c: XZ; r: number }>;
}

export type RoachState = 'wander' | 'pause' | 'scatter' | 'hide' | 'gather';

export interface Roach {
  id: string;
  zone: string;
  x: number;
  y: number;
  z: number;
  /** Heading (rad, three's yaw: 0 faces +z). */
  heading: number;
  speed: number;
  state: RoachState;
  /** Seconds left in a pause or a hide; seconds spent in a scatter. */
  timer: number;
  target: XZ;
  home: XZ;
  /** Distance run in the current scatter (m). */
  run: number;
  /** Gait phase (rad), for the legs. */
  gait: number;
  rng: number;
}

export interface RoachWorld {
  zone: RoachZoneSpec;
  blocks: Footprint[];
}

/** True when a cockroach can stand at (x, z) in its zone: inside the rectangle, off every footprint and avoid circle. */
export function roachFree(w: RoachWorld, x: number, z: number, r = ROACH_RADIUS): boolean {
  const zn = w.zone;
  if (x < zn.min[0] + r || x > zn.max[0] - r || z < zn.min[1] + r || z > zn.max[1] - r) return false;
  for (const a of zn.avoid ?? []) if (Math.hypot(x - a.c[0], z - a.c[1]) < a.r + r) return false;
  for (const f of w.blocks) if (footprintHit(f, x, z, r)) return false;
  return true;
}

function rand(r: Roach): number {
  const [v, s] = nextRand(r.rng);
  r.rng = s;
  return v;
}

/** A free point within `rad` of `c` (seeded tries), or `c`'s nearest free try, or null. */
function freeNear(w: RoachWorld, c: XZ, rad: number, next: () => number, tries = 24): XZ | null {
  for (let i = 0; i < tries; i++) {
    const a = next() * 2 * Math.PI;
    const d = rad * Math.sqrt(next());
    const x = c[0] + Math.cos(a) * d;
    const z = c[1] + Math.sin(a) * d;
    if (roachFree(w, x, z)) return [x, z];
  }
  return null;
}

/**
 * The zone's cockroaches at rest: each one near a home (round robin), placed on a free spot by seeded tries. Ones with no
 * free spot near any home are left out (a zone with no free floor has none).
 */
export function spawnRoaches(w: RoachWorld): Roach[] {
  const out: Roach[] = [];
  const zn = w.zone;
  let state = creatureSeed(zn.id);
  const next = (): number => {
    const [v, s] = nextRand(state);
    state = s;
    return v;
  };
  const homes = zn.homes.length > 0 ? zn.homes : [[(zn.min[0] + zn.max[0]) / 2, (zn.min[1] + zn.max[1]) / 2] as XZ];
  for (let i = 0; i < zn.count; i++) {
    let home: XZ | null = null;
    let at: XZ | null = null;
    for (let k = 0; k < homes.length && !at; k++) {
      const h = homes[(i + k) % homes.length] as XZ;
      at = freeNear(w, h, 0.25, next);
      if (at) home = h;
    }
    if (!at || !home) continue;
    const r: Roach = { id: `${zn.id}_${i}`, zone: zn.id, x: at[0], y: zn.y, z: at[1], heading: next() * 2 * Math.PI, speed: 0, state: 'pause', timer: 0.3 + next() * 2.5, target: at, home, run: 0, gait: next() * 6.28, rng: (creatureSeed(zn.id) ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0 };
    out.push(r);
  }
  return out;
}

/** What scares a cockroach: the rat's feet, a guard's feet, a carried light's pool on the floor (world m). */
export type Threat = V3;

export interface RoachStepOpts {
  reduced: boolean;
}

/** The nearest threat on the cockroach's floor within `range` (horizontal m), or null. */
export function nearestThreat(r: Roach, threats: readonly Threat[], range: number): { p: Threat; d: number } | null {
  let best: { p: Threat; d: number } | null = null;
  for (const p of threats) {
    if (Math.abs(p[1] - r.y) > SCATTER_DY) continue;
    const d = Math.hypot(p[0] - r.x, p[2] - r.z);
    if (d < range && (!best || d < best.d)) best = { p, d };
  }
  return best;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Turns `from` toward `to` by at most `max` rad. */
function turnToward(from: number, to: number, max: number): number {
  const d = wrap(to - from);
  return from + Math.max(-max, Math.min(max, d));
}

/** Heading (three's yaw) that faces from (x, z) toward (tx, tz). */
const yawTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);

/**
 * Moves the cockroach `dist` along its heading if the spot is free; otherwise tries headings turned 0.5, 1.0, 1.6 rad either
 * way and back, and takes the first free one. Returns the distance moved (0 when boxed in).
 */
function moveFree(w: RoachWorld, r: Roach, dist: number): number {
  if (dist <= 0) return 0;
  for (const turn of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, Math.PI]) {
    const h = r.heading + turn;
    const x = r.x + Math.sin(h) * dist;
    const z = r.z + Math.cos(h) * dist;
    if (roachFree(w, x, z)) {
      r.x = x;
      r.z = z;
      if (turn !== 0) r.heading = h;
      return dist;
    }
  }
  return 0;
}

export type CreatureSoundKind = 'skitter' | 'flutter';
export interface CreatureSound {
  kind: CreatureSoundKind;
  pos: V3;
  /** The creature it came from (a roach or swarm id). */
  from: string;
}

/**
 * One cockroach step of `dt` seconds (sub-stepped at `ROACH_SUBSTEP`). Wander (walk to a seeded spot near home, pause),
 * scatter away from the nearest threat inside `SCATTER_RANGE` (a burst up to `SCATTER_SPEED`, at most `SCATTER_MAX_RUN`
 * metres or `SCATTER_MAX_TIME`), hide still for a while, then gather back home. Returns a skitter sound when a scatter
 * starts. Only ever moves on its zone's floor plane, never into a footprint.
 */
export function stepRoach(w: RoachWorld, r: Roach, dt: number, threats: readonly Threat[], o: RoachStepOpts): CreatureSound | null {
  let sound: CreatureSound | null = null;
  let left = Math.max(0, Math.min(1, dt));
  while (left > 1e-9) {
    const h = Math.min(ROACH_SUBSTEP, left);
    left -= h;
    const s = subStep(w, r, h, threats, o);
    if (s && !sound) sound = s;
  }
  return sound;
}

function subStep(w: RoachWorld, r: Roach, h: number, threats: readonly Threat[], o: RoachStepOpts): CreatureSound | null {
  const near = nearestThreat(r, threats, SCATTER_RANGE);
  let sound: CreatureSound | null = null;
  if (near && r.state !== 'scatter') {
    r.state = 'scatter';
    r.timer = 0;
    r.run = 0;
    // Away from the threat, a little off the straight line (seeded), so a group fans out.
    r.heading = yawTo(near.p[0], near.p[2], r.x, r.z) + (rand(r) - 0.5) * 1.0;
    sound = { kind: 'skitter', pos: [r.x, r.y, r.z], from: r.id };
  }
  const walk = (WALK_SPEED[0] + (WALK_SPEED[1] - WALK_SPEED[0]) * 0.5) * (o.reduced ? REDUCED_WALK : 1);
  switch (r.state) {
    case 'scatter': {
      r.timer += h;
      const top = o.reduced ? SCATTER_SPEED_REDUCED : SCATTER_SPEED;
      const acc = o.reduced ? SCATTER_ACCEL_REDUCED : SCATTER_ACCEL;
      r.speed = Math.min(top, SCATTER_MAX_SPEED, r.speed + acc * h);
      // Keep running away from whatever is nearest within the clear range (it may follow).
      const chase = nearestThreat(r, threats, SCATTER_CLEAR);
      if (chase) r.heading = turnToward(r.heading, yawTo(chase.p[0], chase.p[2], r.x, r.z), 10 * h);
      const moved = moveFree(w, r, r.speed * h);
      r.run += moved;
      if (moved === 0) r.speed = 0;
      if (!chase || r.run >= SCATTER_MAX_RUN || r.timer >= SCATTER_MAX_TIME) {
        r.state = 'hide';
        r.timer = 1.5 + rand(r) * 2.5;
        r.speed = 0;
      }
      break;
    }
    case 'hide': {
      r.speed = 0;
      r.timer -= h;
      if (r.timer <= 0) {
        r.state = 'gather';
        r.target = freeNear(w, r.home, 0.12, () => rand(r)) ?? r.home;
      }
      break;
    }
    case 'pause': {
      r.speed = 0;
      r.timer -= h;
      if (r.timer <= 0) {
        r.state = 'wander';
        r.target = freeNear(w, r.home, WANDER_RADIUS, () => rand(r)) ?? r.home;
      }
      break;
    }
    case 'wander':
    case 'gather': {
      const d = Math.hypot(r.target[0] - r.x, r.target[1] - r.z);
      if (d < 0.02) {
        r.state = 'pause';
        r.timer = 0.6 + rand(r) * 2.4;
        r.speed = 0;
        break;
      }
      r.speed = Math.min(walk, r.speed + 1.0 * h);
      r.heading = turnToward(r.heading, yawTo(r.x, r.z, r.target[0], r.target[1]), 5 * h);
      const moved = moveFree(w, r, Math.min(d, r.speed * h));
      if (moved === 0) {
        // Boxed in on the way: give up this leg.
        r.state = 'pause';
        r.timer = 0.4 + rand(r);
        r.speed = 0;
      }
      break;
    }
  }
  // Legs cycle with the distance walked (a stride about 1.4 cm), so a still cockroach stands still.
  r.gait += (r.speed * h * 2 * Math.PI) / 0.014;
  if (r.gait > 1e4) r.gait -= 2 * Math.PI * Math.floor(r.gait / (2 * Math.PI));
  return sound;
}

/** Where a carried light's beam meets a floor at `floorY` within `reach` m of the lens, or null (pointing up, too far). */
export function beamFloorPoint(pos: V3, dir: V3, floorY: number, reach = 6): V3 | null {
  if (dir[1] >= -1e-3) return null;
  const k = (floorY - pos[1]) / dir[1];
  if (k <= 0 || k > reach) return null;
  return [pos[0] + dir[0] * k, floorY, pos[2] + dir[2] * k];
}

/** A moth swarm's flutter: one now and then near the rat (seconds between, seeded by the time slot). */
export const FLUTTER_SLOT = 3.2;
/** True when the swarm flutters in time slot `n` (about every other slot). */
export function flutterIn(swarm: string, n: number): boolean {
  return hash01(creatureSeed(swarm), n) < 0.5;
}
