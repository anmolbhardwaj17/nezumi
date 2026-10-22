import * as THREE from 'three';
import itemsJson from '../../../harness/data/items.json';
import { createRng, hashSeed, type Rng } from '../../core/rng';
import { footprintHit, type Footprint } from '../creatures/creatures';
import { placementQuat, type Placement } from '../prefabs/placement';

/**
 * Loose clutter that reacts to the rat (P2B-029, the Chapter 1 slice of P7-084). Pure logic: which scatter props react and
 * how, the pool of live bodies promoted from the resting instances near the rat, and each body's motion (a cap or coin
 * rolls on its rim and settles with a wobble, a receipt or wrapper slides and flutters, a butt or paper ball tumbles a
 * short way). `clutterSet.ts` draws the instances and writes each body's matrix back into them.
 *
 * Not physics bodies: a custom, seeded, one way sim. The rat pushes clutter; clutter never pushes the rat, never makes a
 * collider (nothing can block a route), never leaves its floor plane and never enters a solid collider's floor footprint.
 * Only the props named in `CLUTTER_PROFILES` react, and never an items.json item, a mission prop or cheese
 * (`clutterProfileOf`). Reactions hand the runtime `ClutterHit`s: a quiet tick sound and a tiny noise (`clutterNoiseRadius`
 * in systems/noise.ts, at most 0.38 m).
 */

export type ClutterMotion = 'roll' | 'slide' | 'tumble';
export type ClutterSound = 'metal' | 'paper';

export interface ClutterProfile {
  motion: ClutterMotion;
  /** Contact radius on the floor (m, at scale 1): against the rat's body and the footprints. */
  radius: number;
  /** roll: the rim radius; tumble: the radius it rolls on. */
  rollRadius: number;
  /** tumble: the pivot's height over the floor (local y at scale 1). */
  pivot: number;
  /** tumble only about its own long axis (local x: a cigarette butt), not about any horizontal axis (a paper ball). */
  axisX?: boolean;
  /** slide: lifts and tips while it slides (a receipt, a wrapper). */
  flutter?: boolean;
  /** Ground deceleration while it moves (m/s^2): rolling is far less than sliding. */
  decel: number;
  /** Share of the rat's speed a push hands it. */
  take: number;
  sound: ClutterSound;
}

/** The scatter props that react, by prefab id. Everything else stays in the region's prop batch. */
export const CLUTTER_PROFILES: Readonly<Record<string, ClutterProfile>> = {
  bottle_cap: { motion: 'roll', radius: 0.0135, rollRadius: 0.0135, pivot: 0, decel: 1.0, take: 0.6, sound: 'metal' },
  coin: { motion: 'roll', radius: 0.0115, rollRadius: 0.0115, pivot: 0, decel: 0.9, take: 0.6, sound: 'metal' },
  pull_tab: { motion: 'slide', radius: 0.016, rollRadius: 0, pivot: 0, decel: 2.4, take: 0.6, sound: 'metal' },
  paper_scrap: { motion: 'slide', radius: 0.05, rollRadius: 0, pivot: 0, flutter: true, decel: 2.2, take: 0.7, sound: 'paper' },
  rubber_band: { motion: 'slide', radius: 0.02, rollRadius: 0, pivot: 0, decel: 3.0, take: 0.5, sound: 'paper' },
  paper_ball: { motion: 'tumble', radius: 0.019, rollRadius: 0.016, pivot: 0.0145, decel: 1.5, take: 0.7, sound: 'paper' },
  cigarette_butt: { motion: 'tumble', radius: 0.016, rollRadius: 0.0042, pivot: 0.0042, axisX: true, decel: 1.1, take: 0.6, sound: 'paper' },
  // P3-027: a bamboo skewer rolls along its own length (local x) like a butt, but drags more (it is long and light).
  yakitori_skewer: { motion: 'tumble', radius: 0.04, rollRadius: 0.0018, pivot: 0.0018, axisX: true, decel: 1.8, take: 0.5, sound: 'paper' },
  // P4-020: a dry leaf on the rooftops slides and lifts like a receipt, light, and drags a lot.
  leaf_dry: { motion: 'slide', radius: 0.03, rollRadius: 0, pivot: 0, flutter: true, decel: 2.6, take: 0.8, sound: 'paper' },
};

/** Tuning. Distances in meters, times in seconds. */
export const CLUTTER = {
  /** At most this many live bodies a region. */
  pool: 24,
  /** Only resting instances within this distance of the rat are promoted to bodies. */
  promote: 1.2,
  /** A body sleeps (is written back and leaves the pool) this long after its last push... */
  sleepAfter: 3,
  /** ...or at once when the rat is this far away. */
  sleepFar: 4,
  /** ...or earlier, once it has been at rest this long. */
  restHold: 0.2,
  restSpeed: 0.01,
  /** The rat's body on the floor: a capsule from `back` behind the feet to `front` ahead, this radius. */
  ratBack: 0.09,
  ratFront: 0.07,
  ratRadius: 0.035,
  /** The rat touches clutter only on the same floor (vertical distance) and when it moves this fast (m/s). */
  floorTol: 0.03,
  minRatSpeed: 0.08,
  /** A body never moves faster than this (m/s). */
  maxSpeed: 1.2,
  /** A landing pushes clutter within this distance of its point, harder for a louder landing. */
  landReach: 0.22,
  /** A cap or coin goes up on its rim only when pushed this fast (m/s); slower, it slides. */
  rollMin: 0.18,
  /** Rim roll: the tilt (rad from flat), how fast it rises, the wobble's length and the curl of its path. */
  rollTilt: 1.25,
  tiltRate: 14,
  wobble: 0.55,
  curl: 0.9,
  /** A rolling body drops into its wobble under this speed. */
  wobbleFrom: 0.1,
  /** A body ticks again only after this long. */
  tickCool: 0.12,
  /** Flutter: tip amplitude (rad) at `flutterSpeed`, its rate (rad/s). */
  flutter: 0.16,
  flutterSpeed: 0.5,
  flutterRate: 26,
} as const;

// ---- Which ids react -----------------------------------------------------------------------------------------------------

function itemIds(): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o['id'] === 'string') out.add(o['id']);
      for (const x of Object.values(o)) if (x && typeof x === 'object') walk(x);
    }
  };
  walk(itemsJson);
  return out;
}

/** Every items.json id (ingredients, dishes, gadgets, parts, cosmetics): pickups the clutter must never move. */
export const PROTECTED_ITEM_IDS: ReadonlySet<string> = itemIds();

/** A mission prop, a mission pickup, cheese or an items.json item: never clutter. */
export function isProtectedId(id: string): boolean {
  return PROTECTED_ITEM_IDS.has(id) || /cheese/i.test(id) || /^m\d{2}_/i.test(id) || /^(scrap|pickup|item|mission)_/i.test(id);
}

/** The profile of a prop that reacts, or null (not clutter, or protected). */
export function clutterProfileOf(id: string): ClutterProfile | null {
  if (isProtectedId(id)) return null;
  return CLUTTER_PROFILES[id] ?? null;
}

/** Splits placements into the ones that react (`clutterProfileOf`) and the rest, order kept. */
export function splitClutter<T extends { id: string }>(list: readonly T[]): { reactive: T[]; rest: T[] } {
  const reactive: T[] = [];
  const rest: T[] = [];
  for (const p of list) (clutterProfileOf(p.id) ? reactive : rest).push(p);
  return { reactive, rest };
}

// ---- Clusters ---------------------------------------------------------------------------------------------------------------

const COIN_TINTS = [0xdfe3ea, 0xd8b04a, 0xe8e0c8];
const CAP_TINTS = [0xe2382b, 0xd9b98a, 0x2ee6d6, 0xc0c4cc, 0xff9e3d];

/**
 * A hand placed cluster of reacting clutter on a floor (seeded): `coins` (coins and a couple of bottle caps, dropped
 * change) or `receipts` (curled receipt strips, a crumpled one and a butt). Each item lies within `spread` of `at`.
 */
export function clutterCluster(seed: string, kind: 'coins' | 'receipts', at: readonly [number, number, number], spread = 0.07): Placement[] {
  const rng = createRng(hashSeed(seed));
  const ids = kind === 'coins' ? ['coin', 'coin', 'bottle_cap', 'coin', 'bottle_cap', 'coin'] : ['paper_scrap', 'paper_ball', 'paper_scrap', 'cigarette_butt'];
  return ids.map((id, i) => {
    const a = i * 2.39996 + rng() * 0.6;
    const d = i === 0 ? 0 : spread * Math.sqrt((i + rng() * 0.5) / ids.length);
    const tilt = (rng() - 0.5) * 0.08;
    const p: Placement = { id, pos: [at[0] + Math.cos(a) * d, at[1], at[2] + Math.sin(a) * d], yaw: rng() * Math.PI * 2, rot: [tilt, 0, tilt * 0.7] };
    if (id === 'coin') p.tint = COIN_TINTS[Math.floor(rng() * COIN_TINTS.length)] as number;
    if (id === 'bottle_cap') p.tint = CAP_TINTS[Math.floor(rng() * CAP_TINTS.length)] as number;
    return p;
  });
}

// ---- The sim ---------------------------------------------------------------------------------------------------------------

/** The rat as clutter sees it this step. */
export interface ClutterRat {
  /** Feet (world). */
  pos: readonly [number, number, number];
  /** Body heading (yaw 0 faces +z). */
  yaw: number;
  /** Horizontal velocity (m/s). */
  vel: readonly [number, number];
  grounded: boolean;
}

/** A landing near clutter: the point and its noise radius (louder is harder). */
export interface ClutterLanding {
  pos: readonly [number, number, number];
  radius: number;
}

/** A reaction: one tick sound and one tiny noise at `pos`. */
export interface ClutterHit {
  index: number;
  id: string;
  pos: [number, number, number];
  speed: number;
  sound: ClutterSound;
  why: 'push' | 'land' | 'wall' | 'settle';
}

export type RollPhase = 'none' | 'up' | 'roll' | 'wobble';

export interface ClutterItem {
  index: number;
  id: string;
  profile: ClutterProfile;
  /** The rest pose: origin (the prefab's floor point), orientation and scale. */
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: number;
  /** The floor it lies on (its first y; a lying cap sits 6 mm over it). */
  floorY: number;
  /** Height of its origin over its floor at rest. */
  restY: number;
  /** Rolls on its rim: upright at rest (its local up near world up). */
  canRoll: boolean;
  /** True while it is a live body. */
  live: boolean;
}

export interface ClutterBody {
  item: ClutterItem;
  /** Floor point: the origin for roll and slide, the pivot's floor point for tumble. */
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Orientation without the rim tilt or the flutter. */
  q: THREE.Quaternion;
  yawRate: number;
  roll: RollPhase;
  tilt: number;
  heading: number;
  curl: number;
  wobbleT: number;
  wobbleFrom: number;
  flutterPhase: number;
  flutterAmp: number;
  /** Seconds since the last push, at rest, since the last tick. */
  age: number;
  rest: number;
  tickT: number;
  /** The most it moved from where it was promoted (m), for probes. */
  travel: number;
  from: [number, number];
  blocks: Footprint[];
  rng: Rng;
}

export interface ClutterSimOptions {
  seed: string;
  /** The solid footprints over a floor height (`floorFootprint` of the region's colliders), cached per cm by the sim. */
  blocksAt?: (floorY: number) => Footprint[];
}

const UP = new THREE.Vector3(0, 1, 0);
const tq = new THREE.Quaternion();
const tv = new THREE.Vector3();
const tv2 = new THREE.Vector3();
const ts = new THREE.Vector3();
const mPos = new THREE.Vector3();
const mQuat = new THREE.Quaternion();

/** The floor point of a resting item: its origin, or its pivot's floor point for a tumbler. */
function floorPointOf(it: ClutterItem): [number, number] {
  if (it.profile.motion === 'tumble') {
    tv.set(0, it.profile.pivot * it.scale, 0).applyQuaternion(it.quat);
    return [it.pos.x + tv.x, it.pos.z + tv.z];
  }
  return [it.pos.x, it.pos.z];
}

/** Distance in xz from a point to the segment a..b, and the closest point. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { d: number; cx: number; cz: number } {
  const ux = bx - ax;
  const uz = bz - az;
  const L = ux * ux + uz * uz;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * ux + (pz - az) * uz) / L)) : 0;
  const cx = ax + ux * t;
  const cz = az + uz * t;
  return { d: Math.hypot(px - cx, pz - cz), cx, cz };
}

export class ClutterSim {
  readonly items: ClutterItem[];
  readonly bodies: ClutterBody[] = [];
  /** Item indices whose matrix changed since `takeDirty`. */
  private readonly dirty = new Set<number>();
  private readonly seed: number;
  private readonly blocksAt: (floorY: number) => Footprint[];
  private readonly blockCache = new Map<number, Footprint[]>();
  /** Resting items within reach of the rat (refreshed when the rat moved 0.1 m). */
  private near: ClutterItem[] = [];
  private nearAt: [number, number, number] | null = null;
  private readonly grid = new Map<string, ClutterItem[]>();
  private serial = 0;
  /** Counters for probes. */
  readonly stats = { promoted: 0, slept: 0, refused: 0, hits: 0, maxLive: 0 };

  constructor(placements: readonly Placement[], opts: ClutterSimOptions) {
    this.seed = hashSeed(opts.seed);
    this.blocksAt = opts.blocksAt ?? (() => []);
    this.items = [];
    placements.forEach((p) => {
      const profile = clutterProfileOf(p.id);
      if (!profile) throw new Error(`clutter: ${p.id} does not react (protected or no profile)`);
      const quat = placementQuat(p);
      const up = tv.set(0, 1, 0).applyQuaternion(quat);
      const floorY = p.rot && Math.abs(Math.abs(p.rot[0]) - Math.PI) < 0.2 ? p.pos[1] - 0.006 * (p.scale ?? 1) : p.pos[1];
      const item: ClutterItem = {
        index: this.items.length,
        id: p.id,
        profile,
        pos: new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]),
        quat,
        scale: p.scale ?? 1,
        floorY,
        restY: p.pos[1] - floorY,
        canRoll: profile.motion === 'roll' && up.y > 0.9,
        live: false,
      };
      this.items.push(item);
      const k = this.cellKey(item.pos.x, item.pos.z);
      const list = this.grid.get(k) ?? [];
      list.push(item);
      this.grid.set(k, list);
    });
  }

  private cellKey(x: number, z: number): string {
    return `${Math.floor(x)},${Math.floor(z)}`;
  }

  private blocks(floorY: number): Footprint[] {
    const k = Math.round(floorY * 100);
    let b = this.blockCache.get(k);
    if (!b) {
      b = this.blocksAt(floorY);
      this.blockCache.set(k, b);
    }
    return b;
  }

  get live(): number {
    return this.bodies.length;
  }

  /** The item indices whose instance matrices must be written (clears the list). */
  takeDirty(): number[] {
    const out = [...this.dirty];
    this.dirty.clear();
    return out;
  }

  /** Resting items within `r` of a point (xz), from the 1 m grid. */
  itemsNear(x: number, z: number, r: number): ClutterItem[] {
    const out: ClutterItem[] = [];
    const n = Math.ceil(r);
    const cx = Math.floor(x);
    const cz = Math.floor(z);
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        for (const it of this.grid.get(`${cx + i},${cz + j}`) ?? []) if (Math.hypot(it.pos.x - x, it.pos.z - z) <= r) out.push(it);
      }
    }
    return out;
  }

  /**
   * Makes a resting item a live body with a push of `v` (m/s, xz). Refused (null) beyond `CLUTTER.promote` of the rat, with
   * the pool full, or for an item that is already live (then the live body gets the push).
   */
  promote(index: number, rat: readonly [number, number, number] | null, v: readonly [number, number]): ClutterBody | null {
    const it = this.items[index];
    if (!it) return null;
    if (it.live) {
      const b = this.bodies.find((x) => x.item === it) ?? null;
      if (b) this.push(b, v);
      return b;
    }
    if (!rat || Math.hypot(it.pos.x - rat[0], it.pos.z - rat[2]) > CLUTTER.promote || this.bodies.length >= CLUTTER.pool) {
      this.stats.refused++;
      return null;
    }
    const [x, z] = floorPointOf(it);
    const rng = createRng((this.seed ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(++this.serial, 0x85ebca6b)) >>> 0);
    const b: ClutterBody = {
      item: it,
      x,
      z,
      vx: 0,
      vz: 0,
      q: it.quat.clone(),
      yawRate: 0,
      roll: 'none',
      tilt: 0,
      heading: 0,
      curl: 0,
      wobbleT: 0,
      wobbleFrom: 0,
      flutterPhase: rng() * Math.PI * 2,
      flutterAmp: 0,
      age: 0,
      rest: 0,
      tickT: CLUTTER.tickCool,
      travel: 0,
      from: [x, z],
      // Footprints within 1.5 m: a body never travels that far before it sleeps.
      blocks: this.blocks(it.floorY).filter((f) => Math.hypot(f.c[0] - x, f.c[1] - z) < 1.5 + (f.kind === 'circle' ? f.r : Math.hypot(f.h[0], f.h[1]))),
      rng,
    };
    it.live = true;
    this.bodies.push(b);
    this.stats.promoted++;
    this.stats.maxLive = Math.max(this.stats.maxLive, this.bodies.length);
    this.push(b, v);
    return b;
  }

  /** Hands a body a push (sets its velocity, spin, and for a cap or coin going fast enough, a roll on its rim). */
  private push(b: ClutterBody, v: readonly [number, number]): void {
    const P = b.item.profile;
    let vx = v[0];
    let vz = v[1];
    const s0 = Math.hypot(vx, vz);
    if (s0 > CLUTTER.maxSpeed) {
      vx *= CLUTTER.maxSpeed / s0;
      vz *= CLUTTER.maxSpeed / s0;
    }
    b.vx = vx;
    b.vz = vz;
    b.age = 0;
    b.rest = 0;
    const s = Math.hypot(vx, vz);
    b.yawRate = (b.rng() - 0.5) * (P.motion === 'slide' ? 14 : 8) * Math.min(1, s / 0.5);
    if (P.flutter) b.flutterAmp = CLUTTER.flutter * Math.min(1, s / CLUTTER.flutterSpeed);
    if (P.motion === 'roll' && b.item.canRoll && s >= CLUTTER.rollMin) {
      if (b.roll === 'none' || b.roll === 'wobble') {
        b.roll = 'up';
        // Up on the rim from flat: drop the grit tilt it rested with (its axis is the rim's own then).
        tv.set(0, 0, 1).applyQuaternion(b.q);
        b.q.setFromAxisAngle(UP, Math.atan2(tv.x, tv.z));
      }
      b.heading = Math.atan2(vx, vz);
      b.curl = (b.rng() < 0.5 ? -1 : 1) * CLUTTER.curl * (0.6 + 0.8 * b.rng());
    }
  }

  /** Sleeps a body: it settles flat where it is and leaves the pool (its last matrix stays in the instance). */
  private sleep(i: number): void {
    const b = this.bodies[i];
    if (!b) return;
    const it = b.item;
    b.tilt = 0;
    b.roll = 'none';
    b.flutterAmp = 0;
    this.pose(b, it.pos, it.quat);
    it.live = false;
    this.dirty.add(it.index);
    this.bodies.splice(i, 1);
    this.stats.slept++;
  }

  /** The body's pose now: origin and orientation (scale is the item's). */
  pose(b: ClutterBody, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const it = b.item;
    const P = it.profile;
    const s = it.scale;
    if (P.motion === 'tumble') {
      // Turned about its pivot, which stays `pivot` over the floor.
      tv.set(0, P.pivot * s, 0).applyQuaternion(b.q);
      pos.set(b.x - tv.x, it.floorY + P.pivot * s - tv.y, b.z - tv.z);
      quat.copy(b.q);
      return;
    }
    if (P.motion === 'roll' && b.tilt > 0) {
      // On its rim: tipped about the travel direction; the rim's low point stays on the floor.
      tq.setFromAxisAngle(tv2.set(Math.sin(b.heading), 0, Math.cos(b.heading)), b.tilt);
      quat.copy(tq).multiply(b.q);
      pos.set(b.x, it.floorY + P.rollRadius * s * Math.sin(b.tilt), b.z);
      return;
    }
    if (P.flutter && b.flutterAmp > 1e-4) {
      // Tips about the axis across its travel; lifted so its low edge stays over the floor.
      const a = b.flutterAmp * Math.sin(b.flutterPhase);
      const sp = Math.hypot(b.vx, b.vz);
      const hx = sp > 1e-4 ? b.vx / sp : 1;
      const hz = sp > 1e-4 ? b.vz / sp : 0;
      tq.setFromAxisAngle(tv2.set(hz, 0, -hx), a);
      quat.copy(tq).multiply(b.q);
      pos.set(b.x, it.floorY + it.restY + P.radius * s * Math.abs(Math.sin(a)) + 0.002 * (b.flutterAmp / CLUTTER.flutter), b.z);
      return;
    }
    quat.copy(b.q);
    pos.set(b.x, it.floorY + it.restY, b.z);
  }

  /** The instance matrix of an item now (live or resting). Always finite. */
  matrixOf(index: number, out: THREE.Matrix4): THREE.Matrix4 {
    const it = this.items[index];
    if (!it) return out.identity();
    const b = it.live ? this.bodies.find((x) => x.item === it) : undefined;
    if (b) {
      this.pose(b, mPos, mQuat);
      out.compose(mPos, mQuat, ts.set(it.scale, it.scale, it.scale));
    } else out.compose(it.pos, it.quat, ts.set(it.scale, it.scale, it.scale));
    return out;
  }

  /** Free floor for a body's contact circle at (x, z). */
  private free(b: ClutterBody, x: number, z: number): boolean {
    const r = b.item.profile.radius * b.item.scale;
    for (const f of b.blocks) if (footprintHit(f, x, z, r)) return false;
    return true;
  }

  /** The rat's pushes and landings on the items near it (promotes them). */
  private contacts(rat: ClutterRat | null, landings: readonly ClutterLanding[], hits: ClutterHit[]): void {
    if (!rat) return;
    const [rx, ry, rz] = rat.pos;
    if (!this.nearAt || Math.hypot(rx - this.nearAt[0], rz - this.nearAt[2]) > 0.1) {
      this.near = this.itemsNear(rx, rz, CLUTTER.promote);
      this.nearAt = [rx, ry, rz];
    }
    const speed = Math.hypot(rat.vel[0], rat.vel[1]);
    if (rat.grounded && speed >= CLUTTER.minRatSpeed) {
      const fx = Math.sin(rat.yaw);
      const fz = Math.cos(rat.yaw);
      const ax = rx - fx * CLUTTER.ratBack;
      const az = rz - fz * CLUTTER.ratBack;
      const bx = rx + fx * CLUTTER.ratFront;
      const bz = rz + fz * CLUTTER.ratFront;
      const candidates: Array<{ x: number; z: number; it: ClutterItem; b: ClutterBody | null }> = [];
      for (const b of this.bodies) candidates.push({ x: b.x, z: b.z, it: b.item, b });
      for (const it of this.near) {
        if (it.live) continue;
        const [x, z] = floorPointOf(it);
        candidates.push({ x, z, it, b: null });
      }
      for (const c of candidates) {
        if (Math.abs(c.it.floorY - ry) > CLUTTER.floorTol) continue;
        const reach = CLUTTER.ratRadius + c.it.profile.radius * c.it.scale;
        const sd = segDist(c.x, c.z, ax, az, bx, bz);
        if (sd.d >= reach) continue;
        // Out of the body along the shortest way (sideways off a rat running straight at it, by a seeded side).
        let nx = c.x - sd.cx;
        let nz = c.z - sd.cz;
        let nl = Math.hypot(nx, nz);
        const jitter = createRng((this.seed ^ Math.imul(c.it.index + 7, 0x27d4eb2d) ^ this.serial) >>> 0);
        if (nl < 1e-5) {
          const side = jitter() < 0.5 ? -1 : 1;
          nx = fz * side;
          nz = -fx * side;
          nl = 1;
        }
        nx /= nl;
        nz /= nl;
        // Met head on, it is knocked aside (forward and out to its side of the rat's line), as a walking paw deflects
        // debris: never pushed straight ahead, where the rat would catch it again and plough it along.
        if (nx * fx + nz * fz > 0.5) {
          const sideOf = (c.x - rx) * fz - (c.z - rz) * fx;
          const side = Math.abs(sideOf) > 1e-4 ? Math.sign(sideOf) : jitter() < 0.5 ? -1 : 1;
          nx = fx * 0.5 + fz * side * 0.866;
          nz = fz * 0.5 - fx * side * 0.866;
        }
        const take = c.it.profile.take * (0.85 + 0.3 * jitter());
        const vx = (rat.vel[0] * 0.6 + nx * speed * 0.9) * take;
        const vz = (rat.vel[1] * 0.6 + nz * speed * 0.9) * take;
        const want = Math.hypot(vx, vz);
        const b = c.b ?? null;
        const have = b ? Math.hypot(b.vx, b.vz) : 0;
        if (b && have >= want * 0.8) continue;
        const body = b ? (this.promote(c.it.index, rat.pos, [vx, vz]), b) : this.promote(c.it.index, rat.pos, [vx, vz]);
        if (!body) continue;
        // Moved clear of the body so the next step does not push it again at once.
        const px = sd.cx + nx * (reach + 0.002);
        const pz = sd.cz + nz * (reach + 0.002);
        if (this.free(body, px, pz)) {
          body.x = px;
          body.z = pz;
        }
        this.tick(body, want, 'push', hits);
        this.dirty.add(c.it.index);
      }
    }
    for (const L of landings) {
      if (Math.hypot(L.pos[0] - rx, L.pos[2] - rz) > CLUTTER.promote) continue;
      for (const it of this.itemsNear(L.pos[0], L.pos[2], CLUTTER.landReach)) {
        if (Math.abs(it.floorY - L.pos[1]) > CLUTTER.floorTol) continue;
        const [x, z] = floorPointOf(it);
        const d = Math.hypot(x - L.pos[0], z - L.pos[2]);
        const k = 1 - d / CLUTTER.landReach;
        if (k <= 0) continue;
        const nx = d > 1e-4 ? (x - L.pos[0]) / d : 1;
        const nz = d > 1e-4 ? (z - L.pos[2]) / d : 0;
        const sp = (0.25 + 0.12 * L.radius) * k * it.profile.take;
        const body = this.promote(it.index, rat.pos, [nx * sp, nz * sp]);
        if (!body) continue;
        this.tick(body, sp, 'land', hits);
        this.dirty.add(it.index);
      }
    }
  }

  private tick(b: ClutterBody, speed: number, why: ClutterHit['why'], hits: ClutterHit[]): void {
    if (b.tickT < CLUTTER.tickCool || speed < 0.03) return;
    b.tickT = 0;
    this.stats.hits++;
    hits.push({ index: b.item.index, id: b.item.id, pos: [b.x, b.item.floorY + 0.005, b.z], speed: Math.round(speed * 1000) / 1000, sound: b.item.profile.sound, why });
  }

  /** Moves one body by dt. */
  private move(b: ClutterBody, dt: number, hits: ClutterHit[]): void {
    const P = b.item.profile;
    const s = b.item.scale;
    b.age += dt;
    b.tickT += dt;
    let sp = Math.hypot(b.vx, b.vz);
    // Rim roll: up onto the rim, roll and curl, then the wobble flat (the heading spins faster as it falls).
    if (b.roll !== 'none') {
      if (b.roll === 'up') {
        b.tilt = Math.min(CLUTTER.rollTilt, b.tilt + CLUTTER.tiltRate * dt);
        if (b.tilt >= CLUTTER.rollTilt) b.roll = 'roll';
      }
      if (b.roll === 'up' || b.roll === 'roll') {
        b.heading += b.curl * dt;
        b.vx = Math.sin(b.heading) * sp;
        b.vz = Math.cos(b.heading) * sp;
        if (b.roll === 'roll' && sp < CLUTTER.wobbleFrom) {
          b.roll = 'wobble';
          b.wobbleT = 0;
          b.wobbleFrom = b.tilt;
        }
      }
      if (b.roll === 'wobble') {
        b.wobbleT += dt;
        const u = Math.min(1, b.wobbleT / CLUTTER.wobble);
        b.tilt = b.wobbleFrom * (1 - u) * (1 - u);
        b.heading += (8 + 34 * u) * dt;
        b.vx *= Math.max(0, 1 - 6 * dt);
        b.vz *= Math.max(0, 1 - 6 * dt);
        if (u >= 1) {
          b.tilt = 0;
          b.roll = 'none';
          b.vx = 0;
          b.vz = 0;
          this.tick(b, 0.12, 'settle', hits);
        }
      }
      sp = Math.hypot(b.vx, b.vz);
    }
    // Ground friction.
    const decel = b.roll === 'up' || b.roll === 'roll' ? P.decel : P.motion === 'roll' ? 2.4 : P.decel;
    if (sp > 0) {
      const k = Math.max(0, sp - decel * dt) / sp;
      b.vx *= k;
      b.vz *= k;
    }
    // A butt slides along its own axis more slowly than it rolls across it.
    if (P.motion === 'tumble' && P.axisX) {
      tv.set(1, 0, 0).applyQuaternion(b.q);
      const al = Math.hypot(tv.x, tv.z);
      if (al > 1e-4) {
        const ax = tv.x / al;
        const az = tv.z / al;
        const along = b.vx * ax + b.vz * az;
        const cut = along * Math.min(1, 6 * dt);
        b.vx -= ax * cut;
        b.vz -= az * cut;
      }
    }
    sp = Math.hypot(b.vx, b.vz);
    const dx = b.vx * dt;
    const dz = b.vz * dt;
    if (sp > 0) {
      // Never into a solid footprint: a blocked axis bounces back a little and ticks.
      let nx = b.x + dx;
      let nz = b.z + dz;
      if (!this.free(b, nx, nz)) {
        let bounced = false;
        if (!this.free(b, nx, b.z)) {
          b.vx *= -0.3;
          nx = b.x;
          bounced = true;
        }
        if (!this.free(b, nx, nz)) {
          b.vz *= -0.3;
          nz = b.z;
          bounced = true;
        }
        if (!this.free(b, nx, nz)) {
          nx = b.x;
          nz = b.z;
        }
        if (bounced) {
          b.heading = Math.atan2(b.vx, b.vz);
          this.tick(b, sp, 'wall', hits);
        }
      }
      const mx = nx - b.x;
      const mz = nz - b.z;
      const ds = Math.hypot(mx, mz);
      b.x = nx;
      b.z = nz;
      b.travel = Math.max(b.travel, Math.hypot(b.x - b.from[0], b.z - b.from[1]));
      if (ds > 0) {
        if (P.motion === 'tumble') {
          if (P.axisX) {
            tv.set(1, 0, 0).applyQuaternion(b.q);
            tv.y = 0;
            if (tv.lengthSq() > 1e-8) {
              tv.normalize();
              // Rolls about its axis by the part of the move across it.
              const across = Math.abs(mx * tv.z - mz * tv.x);
              const sgn = Math.sign(mz * tv.x - mx * tv.z) || 1;
              tq.setFromAxisAngle(tv, (sgn * across) / (P.rollRadius * s));
              b.q.premultiply(tq);
            }
          } else {
            tv.set(mz, 0, -mx).normalize();
            tq.setFromAxisAngle(tv, ds / (P.rollRadius * s));
            b.q.premultiply(tq);
          }
        } else if (P.motion === 'roll' && b.tilt > 0) {
          // Spins about its own axis as it rolls on the rim.
          tq.setFromAxisAngle(UP, ds / (P.rollRadius * s));
          b.q.multiply(tq);
        }
      }
    }
    if (b.yawRate !== 0) {
      tq.setFromAxisAngle(UP, b.yawRate * dt);
      b.q.premultiply(tq);
      b.yawRate *= Math.max(0, 1 - 5 * dt);
      if (Math.abs(b.yawRate) < 0.05) b.yawRate = 0;
    }
    if (P.flutter) {
      b.flutterPhase += CLUTTER.flutterRate * dt;
      b.flutterAmp = Math.min(b.flutterAmp, CLUTTER.flutter * Math.min(1, Math.hypot(b.vx, b.vz) / CLUTTER.flutterSpeed));
      if (b.flutterAmp < 0.004) b.flutterAmp = 0;
    }
    b.q.normalize();
    const moving = Math.hypot(b.vx, b.vz) > CLUTTER.restSpeed || b.roll !== 'none' || b.yawRate !== 0 || b.flutterAmp > 0;
    b.rest = moving ? 0 : b.rest + dt;
    this.dirty.add(b.item.index);
  }

  /**
   * One fixed step: the rat's pushes and landings promote and push items near it, every body moves, and bodies sleep after
   * `CLUTTER.sleepAfter` s since their last push, at rest, or with the rat `CLUTTER.sleepFar` away. Returns the reactions.
   */
  step(dt: number, rat: ClutterRat | null, landings: readonly ClutterLanding[] = []): ClutterHit[] {
    const hits: ClutterHit[] = [];
    if (dt <= 0) return hits;
    this.contacts(rat, landings, hits);
    for (const b of this.bodies) this.move(b, dt, hits);
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i] as ClutterBody;
      const far = rat ? Math.hypot(b.x - rat.pos[0], b.z - rat.pos[2]) > CLUTTER.sleepFar : true;
      if (far || b.age >= CLUTTER.sleepAfter || b.rest >= CLUTTER.restHold) this.sleep(i);
    }
    return hits;
  }

  /** Every live body's state, for probes. */
  bodiesInfo(): Array<{ index: number; id: string; pos: [number, number, number]; speed: number; roll: RollPhase; tilt: number; age: number; travel: number }> {
    return this.bodies.map((b) => ({
      index: b.item.index,
      id: b.item.id,
      pos: [r4(b.x), r4(b.item.floorY), r4(b.z)],
      speed: r4(Math.hypot(b.vx, b.vz)),
      roll: b.roll,
      tilt: r4(b.tilt),
      age: r4(b.age),
      travel: r4(b.travel),
    }));
  }

}

const r4 = (n: number): number => Math.round(n * 10000) / 10000;
