import type * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { HumanNav } from '../../world/nav/navmesh';
import { COMBAT } from './combat';
import { Guard, type GuardEnv, type GuardInfo } from './guard';
import { hypot2 } from './math';
import { resolveSpawn, type ActorSpawn, type AnchorLookup } from './spawn';

/**
 * The guards of the current region. Spawns come from `BuiltRegion.actors` and from the mission (`MissionDef.actors`);
 * each is resolved against the region's anchors. `step` runs in the fixed step before `physics.step`, `sync` per render
 * frame, `dispose` when the region goes (bodies, meshes, bus listeners).
 */
export class GuardSystem {
  private readonly list = new Map<string, Guard>();

  constructor(
    private readonly bus: EventBus<GameEvents>,
    private readonly physics: PhysicsWorld | null,
    private readonly nav: HumanNav | null,
    private readonly scene: THREE.Object3D,
    private readonly anchor: AnchorLookup,
    private readonly env: GuardEnv,
  ) {}

  /** Spawns one guard. Returns it, or null when an anchor is missing or the id is taken (reported in `missing`). */
  spawn(spec: ActorSpawn): { guard: Guard | null; missing: string[] } {
    if (this.list.has(spec.id)) return { guard: null, missing: [] };
    const { spawn, missing } = resolveSpawn(spec, this.anchor);
    if (!spawn) return { guard: null, missing };
    const guard = new Guard(spawn, this.bus, this.physics, this.nav);
    guard.onAlert = (g, at) => this.call(g, at);
    this.scene.add(guard.object);
    this.list.set(spec.id, guard);
    return { guard, missing: [] };
  }

  /** A guard shouted: every other human within `COMBAT.callRadius` goes to investigate where the rat was. */
  private call(from: Guard, at: Vec3Tuple): void {
    for (const g of this.list.values()) {
      if (g === from || hypot2(g.pos, from.pos) > COMBAT.callRadius) continue;
      g.called(at);
    }
  }

  /** Removes one guard (a mission that ends, a retry). */
  remove(id: string): boolean {
    const g = this.list.get(id);
    if (!g) return false;
    g.dispose();
    this.list.delete(id);
    return true;
  }

  get(id: string): Guard | undefined {
    return this.list.get(id);
  }

  get guards(): IterableIterator<Guard> {
    return this.list.values();
  }

  get count(): number {
    return this.list.size;
  }

  step(dt: number): void {
    for (const g of this.list.values()) g.step(dt, this.env);
  }

  sync(alpha: number): void {
    for (const g of this.list.values()) g.sync(alpha);
  }

  /** Read only state of every guard (or one), for `region('aiState')` and the autopilot. */
  info(id?: string): GuardInfo[] {
    const out: GuardInfo[] = [];
    for (const g of this.list.values()) if (!id || g.spec.id === id) out.push(g.info());
    return out;
  }

  positions(): Vec3Tuple[] {
    return [...this.list.values()].map((g) => g.pos);
  }

  dispose(): void {
    for (const g of this.list.values()) g.dispose();
    this.list.clear();
  }
}
