import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import type { PhysicsWorld } from '../physics/world';
import { PropKit } from './prefabs/propKit';
import { prefabDef, RAFT_PREFABS } from './prefabs/library';
import { carryFeet, newRaftState, onRaft, pathLength, RAFT, raftPose, stepRaft, type RaftPlacement, type RaftPose, type RaftSpec, type RaftState } from '../systems/rafts';

/**
 * P5-005 the rafts of a region (`BuiltRegion.rafts`, rules in `systems/rafts.ts`): each one is its prefab's mesh (`raft_<kind>`,
 * one or two draws) and one moving box collider (tag `raft_<id>`, its top the deck's top, `RAFT.thickness` deep so a swimmer
 * bumps its side instead of slipping under it). The region runtime steps them once per fixed step after the rat's step (the
 * `carryRat` slot): each raft drifts, bobs and sinks, the rat standing on one is carried by the raft's own move, and the
 * colliders and meshes follow.
 */
export interface LiveRaft {
  spec: RaftSpec;
  st: RaftState;
  obj: THREE.Group;
  tag: string;
  /** The prefab's height (m): the mesh sits with its top at the deck's top. */
  height: number;
  pose: RaftPose;
}

export interface RaftStepOut {
  /** Where the rat's feet go this step (he rides a raft), or null; with the deck's move: its turn about its old centre. */
  carried: Vec3Tuple | null;
  pivot: [number, number];
  dyaw: number;
  move: Vec3Tuple;
  boarded: LiveRaft | null;
  sank: LiveRaft[];
}

const yawQuat = (yaw: number): [number, number, number, number] => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];

export class RaftField {
  readonly rafts: LiveRaft[] = [];
  private readonly kit = new PropKit().register(RAFT_PREFABS);
  private shown = true;

  constructor(
    placements: readonly RaftPlacement[],
    private readonly physics: PhysicsWorld,
    parent: THREE.Object3D,
  ) {
    for (const p of placements) {
      const id = `raft_${p.kind}`;
      const def = prefabDef(id);
      const spec: RaftSpec = { ...p, half: p.half ?? [def.size[0] / 2, def.size[2] / 2] };
      const st = newRaftState(spec);
      const obj = this.kit.object(id);
      obj.name = `raft:${p.id}`;
      parent.add(obj);
      const tag = `raft_${p.id}`;
      const pose = raftPose(spec, st);
      physics.addStatics([{ shape: 'box', pos: this.colliderPos(pose), half: [spec.half[0], RAFT.thickness / 2, spec.half[1]], rot: yawQuat(pose.yaw), tag, surface: def.surface ?? 'wood' }]);
      const r: LiveRaft = { spec, st, obj, tag, height: def.size[1], pose };
      this.place(r);
      this.rafts.push(r);
    }
  }

  private colliderPos(p: RaftPose): [number, number, number] {
    return [p.x, p.top - RAFT.thickness / 2, p.z];
  }

  private place(r: LiveRaft): void {
    r.obj.position.set(r.pose.x, r.pose.top - r.height, r.pose.z);
    r.obj.rotation.set(0, r.pose.yaw, 0);
    this.physics.moveStatic(r.tag, this.colliderPos(r.pose), yawQuat(r.pose.yaw));
  }

  /**
   * One fixed step. `feet` is the rat's feet after its own step and `standing` whether it stands on something (ground mode);
   * `flowSpeed(x, z)` the current's speed under a raft. Returns the carried feet (null when the rat rides none).
   */
  step(dt: number, feet: Vec3Tuple | null, standing: boolean, flowSpeed: (x: number, z: number) => number): RaftStepOut {
    const out: RaftStepOut = { carried: null, pivot: [0, 0], dyaw: 0, move: [0, 0, 0], boarded: null, sank: [] };
    let taken = false;
    for (const r of this.rafts) {
      const before = r.pose;
      const riding = !taken && feet !== null && standing && onRaft(r.spec, before, feet);
      if (riding) taken = true;
      const res = stepRaft(r.spec, r.st, dt, flowSpeed(before.x, before.z), riding);
      r.pose = raftPose(r.spec, r.st);
      if (riding && feet) {
        out.carried = carryFeet(before, r.pose, feet);
        out.pivot = [before.x, before.z];
        out.dyaw = r.pose.yaw - before.yaw;
        out.move = [r.pose.x - before.x, r.pose.top - before.top, r.pose.z - before.z];
      }
      if (res.boarded) out.boarded = r;
      if (res.sank) out.sank.push(r);
      this.place(r);
    }
    return out;
  }

  get(id: string): LiveRaft | undefined {
    return this.rafts.find((r) => r.spec.id === id);
  }

  /**
   * Debug staging: put a raft at `s` m along its path (or `end` 'a' | 'b'), drifting `dir`, with a pause of `dwell` s, held
   * still (`hold`), its sink clock reset (`reset`).
   */
  stage(id: string, o: { s?: number; end?: 'a' | 'b'; dir?: 1 | -1; dwell?: number; hold?: boolean; reset?: boolean }): boolean {
    const r = this.get(id);
    if (!r) return false;
    const len = pathLength(r.spec);
    if (o.end === 'a') r.st.s = 0;
    else if (o.end === 'b') r.st.s = len;
    if (typeof o.s === 'number' && Number.isFinite(o.s)) r.st.s = Math.max(0, Math.min(len, o.s));
    if (o.dir === 1 || o.dir === -1) r.st.dir = o.dir;
    if (typeof o.dwell === 'number' && Number.isFinite(o.dwell)) r.st.dwell = Math.max(0, o.dwell);
    if (typeof o.hold === 'boolean') r.st.hold = o.hold;
    if (o.reset) {
      r.st.phase = 'float';
      r.st.phaseT = 0;
      r.st.depth = 0;
      r.st.weight = 0;
      r.st.left = 0;
    }
    r.pose = raftPose(r.spec, r.st);
    this.place(r);
    return true;
  }

  /** Debug: draw the rafts or not (the perf check's baseline); the colliders stay. */
  show(on: boolean): void {
    this.shown = on;
    for (const r of this.rafts) r.obj.visible = on;
  }

  snapshot(): { shown: boolean; rafts: Array<Record<string, unknown>> } {
    const r4 = (n: number): number => Math.round(n * 10000) / 10000;
    return {
      shown: this.shown,
      rafts: this.rafts.map((r) => ({
        id: r.spec.id,
        kind: r.spec.kind,
        sinks: r.spec.sinks === true,
        a: r.spec.a,
        b: r.spec.b,
        half: r.spec.half,
        surface: r.spec.surface,
        pos: [r4(r.pose.x), r4(r.pose.top), r4(r.pose.z)],
        yaw: r4(r.pose.yaw),
        top: r4(r.pose.top),
        s: r4(r.st.s),
        len: r4(pathLength(r.spec)),
        dir: r.st.dir,
        dwell: r4(r.st.dwell),
        hold: r.st.hold,
        rider: r.st.rider,
        weight: r4(r.st.weight),
        phase: r.st.phase,
        phaseT: r4(r.st.phaseT),
        left: r4(r.st.left),
        depth: r4(r.st.depth),
      })),
    };
  }

  dispose(): void {
    for (const r of this.rafts) {
      r.obj.removeFromParent();
      this.physics.removeStatics(r.tag);
    }
    this.rafts.length = 0;
    this.kit.dispose();
  }
}
