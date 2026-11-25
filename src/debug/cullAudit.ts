import * as THREE from 'three';
import { labelOf } from './drawStats';

/**
 * P7-445: does any actor's drawn body leave its frustum cull sphere? P7-417 culls rats and humans (and P7-445 cats) by a
 * sphere given up front (the rest pose's, at twice its radius), so a part of the body that left that sphere could vanish
 * while it is still in frame (and its shadow with it). The check is camera free: the worst ratio, over every skinned vertex
 * as drawn now, of its distance from the sphere's centre to the sphere's radius. Under 1 means no camera can cull the
 * mesh while any of it is in view. Debug only: `region('cullAudit', {on, every, reset})`, and `?cullaudit=1` runs it from
 * boot and logs a console error the first time a culled mesh label goes past CULL_AUDIT_LIMIT (so any scenario or mission run with
 * NEZUMI_QUERY=cullaudit=1 fails on it).
 */
export interface CullAuditRow {
  label: string;
  /** Worst vertex distance / sphere radius seen (under 1: never culled while in view). */
  worst: number;
  /** Frustum culled now (false with ?actorlod=0: the ratio is still measured). */
  culled: boolean;
  meshes: number;
  samples: number;
}

/** Over this a culled mesh fails the audit (3 percent headroom under 1, where it would vanish). */
export const CULL_AUDIT_LIMIT = 0.97;

const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _pre = new THREE.Matrix4();

/** Worst skinned vertex distance from `mesh`'s bounding sphere centre over its radius, both in the world, as drawn now. */
export function cullMargin(mesh: THREE.SkinnedMesh): number {
  const sphere = mesh.boundingSphere;
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position');
  const si = geo.getAttribute('skinIndex');
  const sw = geo.getAttribute('skinWeight');
  if (!sphere || !pos || !si || !sw) return 0;
  const bones = mesh.skeleton.bones;
  const inv = mesh.skeleton.boneInverses;
  // One matrix a bone: world from the bind space vertex (three's skinning, then the model matrix).
  _pre.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
  const mats = new Float32Array(bones.length * 16);
  for (let b = 0; b < bones.length; b++) {
    _m.multiplyMatrices(_pre, (bones[b] as THREE.Bone).matrixWorld).multiply(inv[b] as THREE.Matrix4).multiply(mesh.bindMatrix);
    mats.set(_m.elements, b * 16);
  }
  _c.copy(sphere.center).applyMatrix4(mesh.matrixWorld);
  const r = sphere.radius * mesh.matrixWorld.getMaxScaleOnAxis();
  if (!(r > 0)) return Infinity;
  const p = pos.array;
  const ia = si.array;
  const wa = sw.array;
  const cx = _c.x, cy = _c.y, cz = _c.z;
  let worst2 = 0;
  for (let v = 0; v < pos.count; v++) {
    const x = p[v * 3] as number, y = p[v * 3 + 1] as number, z = p[v * 3 + 2] as number;
    let ox = 0, oy = 0, oz = 0;
    for (let k = 0; k < 4; k++) {
      const w = wa[v * 4 + k] as number;
      if (w === 0) continue;
      const o = (ia[v * 4 + k] as number) * 16;
      ox += w * ((mats[o] as number) * x + (mats[o + 4] as number) * y + (mats[o + 8] as number) * z + (mats[o + 12] as number));
      oy += w * ((mats[o + 1] as number) * x + (mats[o + 5] as number) * y + (mats[o + 9] as number) * z + (mats[o + 13] as number));
      oz += w * ((mats[o + 2] as number) * x + (mats[o + 6] as number) * y + (mats[o + 10] as number) * z + (mats[o + 14] as number));
    }
    const d2 = (ox - cx) * (ox - cx) + (oy - cy) * (oy - cy) + (oz - cz) * (oz - cz);
    if (d2 > worst2) worst2 = d2;
  }
  return Math.sqrt(worst2) / r;
}

function shown(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
}

/** The audit's state: one row a mesh label, kept across frames and region loads until a reset. */
export class CullAudit {
  private readonly rows = new Map<string, CullAuditRow>();
  private readonly reported = new Set<string>();
  private raf = 0;
  private frame = 0;
  constructor(
    private readonly scene: () => THREE.Object3D | null,
    private readonly logOver = false,
  ) {}

  get on(): boolean {
    return this.raf !== 0;
  }

  /** Measures every shown skinned mesh with a given bounding sphere once. */
  sample(): void {
    const root = this.scene();
    if (!root) return;
    const seen = new Map<string, number>();
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh || !m.boundingSphere || !shown(m)) return;
      const label = labelOf(m, null).replace(/ \[\?\]$/, '');
      const k = cullMargin(m);
      seen.set(label, (seen.get(label) ?? 0) + 1);
      const row = this.rows.get(label) ?? { label, worst: 0, culled: m.frustumCulled, meshes: 0, samples: 0 };
      row.worst = Math.max(row.worst, Number(k.toFixed(3)));
      row.culled = m.frustumCulled;
      row.samples++;
      this.rows.set(label, row);
      if (this.logOver && k > CULL_AUDIT_LIMIT && m.frustumCulled && !this.reported.has(label)) {
        this.reported.add(label);
        console.error(`cullAudit: ${label} drew ${(k * 100).toFixed(0)} percent of its cull sphere's radius out (over ${CULL_AUDIT_LIMIT * 100}: it can vanish in frame)`);
      }
    });
    for (const [label, n] of seen) {
      const row = this.rows.get(label);
      if (row) row.meshes = Math.max(row.meshes, n);
    }
  }

  /** Samples every `every`th animation frame until stopped. */
  start(every = 1): void {
    this.stop();
    const tick = (): void => {
      this.raf = requestAnimationFrame(tick);
      if (this.frame++ % Math.max(1, every) === 0) this.sample();
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  reset(): void {
    this.rows.clear();
    this.reported.clear();
  }

  report(): CullAuditRow[] {
    return [...this.rows.values()].sort((a, b) => b.worst - a.worst);
  }
}
