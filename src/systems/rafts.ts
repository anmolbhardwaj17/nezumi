import type { Vec3Tuple } from '../core/events';

/**
 * Floating platforms (P5-005, GAME.md "Chapter 4 systems": Floating platforms). Trash rafts (a crate lid, a foam block, a
 * bottle bundle; prefabs `raft_<kind>`) 0.6 to 1.2 m across float on a current: each drifts between the two ends of its path
 * and back at 0.6 of the current's speed under it (pausing `dwell` s at each end), bobs 0.03 m and sways a little about its
 * yaw. A rat standing on one is carried with it (its feet moved by the raft's own move each step, turn included: the
 * runtime's carry step, the same place the neon sign's `carryRat` runs) and can jump off. A `sinks` raft takes 2.5 s of
 * weight, then goes 0.3 m down over 1.5 s (a splash noise 1.0 m, `raft:sink`): the rat ends in the water swimming, no harm
 * done; it comes back up (over 1.5 s) 4 s after the rat left it.
 *
 * Pure: the drift, the bob, the sink clock, the ride test and the carry transform. `world/raftField.ts` builds the meshes
 * and the moving colliders and runs it.
 */
export const RAFT = {
  /** Drift speed as a share of the current's speed under the raft, and the least drift (still water, m/s). */
  drift: 0.6,
  minDrift: 0.08,
  /** Bob amplitude (m) and period (s); yaw sway (rad) and period (s). */
  bob: 0.03,
  bobPeriod: 2.4,
  sway: 0.1,
  swayPeriod: 7,
  /** Pause at each end of the path (s). */
  dwell: 1.2,
  /** Deck top over the water's surface at rest (m), and the collider's thickness under the deck (m). */
  freeboard: 0.06,
  thickness: 0.14,
  /** The sink: weight (s on it), depth (m), the time to go down (s), back up after the rat left (s), the time to come up (s). */
  sink: { weight: 2.5, depth: 0.3, time: 1.5, back: 4, rise: 1.5 },
  /** Splash noise radius when it starts to sink (m). */
  splash: 1.0,
  /** Feet count as on the deck within this height over (and under) its top, and this far past its edge (m). */
  ride: { up: 0.035, down: 0.04, margin: 0.02 },
  /** Allowed raft size (m, the longest side). */
  size: [0.6, 1.2] as [number, number],
} as const;

export type RaftKind = 'crate_lid' | 'foam_block' | 'bottle_bundle';

export interface RaftSpec {
  id: string;
  kind: RaftKind;
  /** The two ends of its drift (x, z, world): it starts at `a`. */
  a: [number, number];
  b: [number, number];
  /** The water's surface (m, world). */
  surface: number;
  /** Half the deck's footprint (x, z in the raft's own frame, m). The field fills it from the prefab's size. */
  half: [number, number];
  /** Yaw of the raft's x axis (rad, 0: x along world x). Default: along the path. */
  yaw?: number;
  /** Sinks under the rat's weight. */
  sinks?: boolean;
}

/** A raft as a region places it (`BuiltRegion.rafts`): its footprint comes from the prefab when `half` is left out. */
export type RaftPlacement = Omit<RaftSpec, 'half'> & { half?: [number, number] };

export type SinkPhase = 'float' | 'sinking' | 'sunk' | 'rising';

export interface RaftState {
  /** Distance along the path from `a` (m) and the way it drifts (1 toward `b`). */
  s: number;
  dir: 1 | -1;
  /** Pause left at an end (s). */
  dwell: number;
  /** The raft's own clock (s): bob and sway. */
  t: number;
  /** Seconds of weight so far (a sinking raft), the sink phase and its clock, seconds since the rat left, the depth now (m). */
  weight: number;
  phase: SinkPhase;
  phaseT: number;
  left: number;
  depth: number;
  /** The rat stood on it last step. */
  rider: boolean;
  /** Held still (debug staging): no drift, bob or sway. */
  hold: boolean;
  /** Phase offsets (0..1) for the bob and the sway, from the id. */
  bobPhase: number;
  swayPhase: number;
}

export interface RaftPose {
  x: number;
  z: number;
  yaw: number;
  /** Deck top (m, world). */
  top: number;
}

/** A 0..1 hash of a string (no Math.random in game code). */
export function hash01(s: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export const pathLength = (r: RaftSpec): number => Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);

export function newRaftState(r: RaftSpec): RaftState {
  return { s: 0, dir: 1, dwell: RAFT.dwell, t: 0, weight: 0, phase: 'float', phaseT: 0, left: 0, depth: 0, rider: false, hold: false, bobPhase: hash01(r.id, 1), swayPhase: hash01(r.id, 2) };
}

const smooth = (u: number): number => {
  const k = Math.max(0, Math.min(1, u));
  return k * k * (3 - 2 * k);
};

/** Where the raft is: its centre, yaw and deck top. */
export function raftPose(r: RaftSpec, st: RaftState): RaftPose {
  const len = pathLength(r);
  const u = len > 1e-9 ? Math.max(0, Math.min(1, st.s / len)) : 0;
  const base = r.yaw ?? Math.atan2(-(r.b[1] - r.a[1]), r.b[0] - r.a[0]);
  const T = 2 * Math.PI;
  const yaw = base + (st.hold ? 0 : RAFT.sway * Math.sin((T * st.t) / RAFT.swayPeriod + T * st.swayPhase));
  const bob = st.hold ? 0 : RAFT.bob * Math.sin((T * st.t) / RAFT.bobPeriod + T * st.bobPhase);
  return { x: r.a[0] + (r.b[0] - r.a[0]) * u, z: r.a[1] + (r.b[1] - r.a[1]) * u, yaw, top: r.surface + RAFT.freeboard + bob - st.depth };
}

/**
 * A point in the raft's own frame (x along its yaw axis, z across): yaw `y` turns world x toward world -z (three's
 * rotation about +y), so local = R(-yaw) (world - centre).
 */
export function toLocal(p: RaftPose, x: number, z: number): [number, number] {
  const dx = x - p.x;
  const dz = z - p.z;
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [dx * c - dz * s, dx * s + dz * c];
}

export function toWorld(p: RaftPose, lx: number, lz: number): [number, number] {
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
}

/** True when feet stand on the deck (over its footprint, at its top). */
export function onRaft(r: RaftSpec, p: RaftPose, feet: Vec3Tuple): boolean {
  const R = RAFT.ride;
  if (feet[1] > p.top + R.up || feet[1] < p.top - R.down) return false;
  const [lx, lz] = toLocal(p, feet[0], feet[2]);
  return Math.abs(lx) <= r.half[0] + R.margin && Math.abs(lz) <= r.half[1] + R.margin;
}

/** Feet carried from one pose to the next: held at their place in the raft's frame (turn, drift and bob). */
export function carryFeet(before: RaftPose, after: RaftPose, feet: Vec3Tuple): Vec3Tuple {
  const [lx, lz] = toLocal(before, feet[0], feet[2]);
  const [x, z] = toWorld(after, lx, lz);
  return [x, feet[1] + (after.top - before.top), z];
}

export interface RaftStepResult {
  /** The rat came onto it this step. */
  boarded: boolean;
  /** It started to sink this step. */
  sank: boolean;
  /** It came back up to floating this step. */
  surfaced: boolean;
}

/**
 * One fixed step: the drift along the path at 0.6 of `flowSpeed` (m/s, the current under it), the pause at each end, the
 * bob clock, and for a `sinks` raft the weight and sink clock (`riding`: the rat stands on it this step).
 */
export function stepRaft(r: RaftSpec, st: RaftState, dt: number, flowSpeed: number, riding: boolean): RaftStepResult {
  const out: RaftStepResult = { boarded: riding && !st.rider, sank: false, surfaced: false };
  st.rider = riding;
  if (!st.hold) {
    st.t += dt;
    const len = pathLength(r);
    if (st.dwell > 0) st.dwell = Math.max(0, st.dwell - dt);
    else if (len > 1e-9) {
      const v = Math.max(RAFT.minDrift, RAFT.drift * Math.max(0, flowSpeed));
      st.s += st.dir * v * dt;
      if (st.s >= len) {
        st.s = len;
        st.dir = -1;
        st.dwell = RAFT.dwell;
      } else if (st.s <= 0) {
        st.s = 0;
        st.dir = 1;
        st.dwell = RAFT.dwell;
      }
    }
  }
  if (!r.sinks) return out;
  const K = RAFT.sink;
  if (riding) {
    st.weight += dt;
    st.left = 0;
  } else {
    if (st.phase === 'float') st.weight = 0;
    st.left += dt;
  }
  st.phaseT += dt;
  if (st.phase === 'float' && st.weight >= K.weight - 1e-9) {
    st.phase = 'sinking';
    st.phaseT = 0;
    out.sank = true;
  }
  if (st.phase === 'sinking') {
    st.depth = K.depth * smooth(st.phaseT / K.time);
    if (st.phaseT >= K.time - 1e-9) {
      st.phase = 'sunk';
      st.phaseT = 0;
      st.depth = K.depth;
    }
  } else if (st.phase === 'sunk') {
    st.depth = K.depth;
    if (!riding && st.left >= K.back - 1e-9) {
      st.phase = 'rising';
      st.phaseT = 0;
    }
  } else if (st.phase === 'rising') {
    st.depth = K.depth * (1 - smooth(st.phaseT / K.rise));
    if (st.phaseT >= K.rise - 1e-9) {
      st.phase = 'float';
      st.phaseT = 0;
      st.depth = 0;
      st.weight = 0;
      out.surfaced = true;
    }
  }
  return out;
}
