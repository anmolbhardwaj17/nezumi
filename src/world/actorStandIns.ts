import * as THREE from 'three';
import { CatModel } from '../actors/cat/catModel';
import { catShapeAhead } from '../actors/cat/catShapeAhead';
import { rivalModel, rivalParams } from '../actors/dobu/rival';
import type { RivalKind } from '../actors/dobu/tuning';
import type { RatModel } from '../actors/rat/ratModel';
import { ratShapeAhead } from '../actors/rat/ratShapeAhead';
import { SkinnedOccluder } from '../render/actorOccluders';
import type { RuntimeActorLooks } from './arrival';

/** Where a stand-in waits for the warm up draw: far under every region (frustum culling is off for that frame). */
const PARK_Y = -60;

interface StandIn {
  label: string;
  object: THREE.Object3D;
  dispose(): void;
}

/**
 * P4-050: the actors a mission adds to a region at run time (`MissionDef.runtimeActors`: M23's white cat, M24's kitten, the
 * Dobu-kai ambushes of M17 and M20). Their bodies are meshed in workers from the run's start (`shapesAhead`; the cat and rat
 * shapes are cached for the page), and one stand-in model per look is drawn in the region load's warm up (or a connector
 * trip's precompile), then parked and held until the next load, so the spawn later builds and compiles nothing. Before this
 * the white cat's appearance froze a frame for 0.4 s and the M20 ambush for 0.5 s. A stand-in is the same model class the
 * spawn builds (`CatModel`, `rivalModel`), so its materials have the spawned actor's program keys.
 */
export class ActorStandIns {
  /** Starts the worker builds of the looks' bodies (resolves true once every one is cached on the page). */
  static shapesAhead(l: RuntimeActorLooks): Promise<boolean> {
    const jobs = [...(l.cats ?? []).map((c) => catShapeAhead(c)), ...(l.rivals ?? []).map((r) => ratShapeAhead(rivalParams(r.kind)))];
    return Promise.all(jobs).then((r) => r.every(Boolean));
  }

  /** True when the looks name nothing. */
  static empty(l: RuntimeActorLooks | null): boolean {
    return !l || ((l.cats ?? []).length === 0 && (l.rivals ?? []).length === 0 && !l.warm);
  }

  private readonly list: StandIn[] = [];
  /** P7-185: models built ahead for the spawns to take (by rival label), drawn in the warm up with the stand-ins. */
  private readonly pool = new Map<string, Array<{ model: RatModel; entry: StandIn; name: string }>>();

  constructor(l: RuntimeActorLooks) {
    for (const look of new Set(l.cats ?? [])) {
      const m = new CatModel({ look });
      this.list.push({ label: `cat:${look}`, object: m.object, dispose: () => m.dispose() });
    }
    const rivals = new Map<string, { kind: RivalKind; carry?: 'capsule'; pool: number }>();
    for (const r of l.rivals ?? []) {
      const label = rivalLabel(r.kind, r.carry);
      const had = rivals.get(label);
      rivals.set(label, { kind: r.kind, ...(r.carry ? { carry: r.carry } : {}), pool: Math.max(had?.pool ?? 0, r.pool ?? 0) });
    }
    for (const [label, r] of rivals) {
      // The first model holds the look's programs until the next load; it is never handed out.
      const m = rivalModel(r.kind, r.carry);
      this.list.push({ label: `rival:${label}`, object: m.object, dispose: () => m.dispose() });
      const spare: Array<{ model: RatModel; entry: StandIn; name: string }> = [];
      for (let i = 0; i < r.pool; i++) {
        const pm = rivalModel(r.kind, r.carry);
        // The spawn's camera occluder fit (every vertex walked) is made here too.
        SkinnedOccluder.of(pm.mesh);
        const entry: StandIn = { label: `pool:${label}`, object: pm.object, dispose: () => pm.dispose() };
        spare.push({ model: pm, entry, name: pm.object.name });
        this.list.push(entry);
      }
      if (spare.length > 0) this.pool.set(label, spare);
    }
    // P4-078: the script's other run time additions (props, boards, effects) in one group.
    const warm = l.warm?.();
    if (warm) {
      const g = new THREE.Group();
      for (const o of warm.objects) g.add(o);
      this.list.push({ label: 'warm', object: g, dispose: () => warm.dispose() });
    }
    for (const s of this.list) {
      s.object.name = `stand-in ${s.label}`;
      s.object.position.set(0, PARK_Y, 0);
      s.object.updateMatrixWorld(true);
    }
  }

  get objects(): THREE.Object3D[] {
    return this.list.map((s) => s.object);
  }

  get labels(): string[] {
    return this.list.map((s) => s.label);
  }

  /**
   * P7-185: a pooled model of this rival look for a spawn to own (out of the stand-ins, placed at its origin), or null when
   * none is left. Only after `park` (the warm up drew it).
   */
  takeRival(kind: RivalKind, carry?: 'capsule'): RatModel | null {
    const spare = this.pool.get(rivalLabel(kind, carry));
    const s = spare?.shift();
    if (!s) return null;
    const i = this.list.indexOf(s.entry);
    if (i >= 0) this.list.splice(i, 1);
    s.model.object.removeFromParent();
    s.model.object.position.set(0, 0, 0);
    s.model.object.name = s.name;
    s.model.object.updateMatrixWorld(true);
    return s.model;
  }

  /** Out of the scene (after the warm up draw); the models stay alive so their programs do. */
  park(): void {
    for (const s of this.list) s.object.removeFromParent();
  }

  dispose(): void {
    for (const s of this.list) {
      s.object.removeFromParent();
      s.dispose();
    }
    this.list.length = 0;
    this.pool.clear();
  }
}

function rivalLabel(kind: RivalKind, carry?: 'capsule'): string {
  return `${kind}${carry ? `+${carry}` : ''}`;
}

/** P4-050: resolves after `ms` at the latest (a cap on waiting for the shape workers). */
export function capWait(p: Promise<unknown>, ms: number): Promise<void> {
  return Promise.race([p.then(() => undefined), new Promise<void>((r) => setTimeout(r, ms))]);
}
