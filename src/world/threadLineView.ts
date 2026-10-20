import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../core/events';
import { THREAD_DRAW, type HookPoint, type ZipLine } from '../systems/threadLine';

/**
 * Drawn Thread-Line things (P3-017). Render only: the region's hook points (a steel screw eye on a short shank with a
 * red paper tag, so a player spots them), its zip lines (unless the region draws them), the line in flight from the
 * paws (and reeling back after a let go) and the loop riding a zip line. While the line holds the rat it is a swing
 * cord (`swingCordView.ts` draws it, bending at the paws). Created by `RegionRuntime.setupPhysics` under the region root.
 */

/** Screw eye (ring radius, wire radius), shank length, tag size (m); the zip loop's ring and wire radius. */
const HOOK = { eye: 0.011, wire: 0.0022, shank: 0.035, tag: [0.026, 0.016, 0.0015] as const, loop: 0.007, loopWire: 0.0014 } as const;

export interface ThreadDraw {
  from: Vec3Tuple;
  to: Vec3Tuple;
  loop: { at: Vec3Tuple; dir: Vec3Tuple } | null;
}

export class ThreadLineView {
  readonly object = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly line: THREE.Mesh;
  private readonly loop: THREE.Mesh;
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly d = new THREE.Vector3();

  constructor(hooks: readonly HookPoint[], zips: readonly ZipLine[]) {
    this.object.name = 'thread_line';
    const steel = this.mat(new THREE.MeshStandardMaterial({ color: 0xa9b1b8, roughness: 0.35, metalness: 0.7 }));
    const red = this.mat(new THREE.MeshStandardMaterial({ color: 0xd8382a, roughness: 0.6, metalness: 0, emissive: 0x3a0806 }));
    const steelParts: THREE.BufferGeometry[] = [];
    const redParts: THREE.BufferGeometry[] = [];
    for (const h of hooks) {
      const [x, y, z] = h.point;
      // The eye's ring stands upright across the way the hook faces (a hook from any side turns to x).
      const yaw = Math.hypot(h.facing[0], h.facing[1]) > 1e-6 ? Math.atan2(h.facing[0], h.facing[1]) : 0;
      const eye = new THREE.TorusGeometry(HOOK.eye, HOOK.wire, 6, 16);
      eye.rotateY(yaw);
      eye.translate(x, y + HOOK.eye, z);
      steelParts.push(eye);
      const shank = new THREE.CylinderGeometry(HOOK.wire * 1.3, HOOK.wire * 1.3, HOOK.shank, 6, 1);
      shank.translate(x, y + 2 * HOOK.eye + HOOK.shank / 2, z);
      steelParts.push(shank);
      const tag = new THREE.BoxGeometry(HOOK.tag[0], HOOK.tag[1], HOOK.tag[2]);
      tag.translate(HOOK.tag[0] / 2 + HOOK.wire * 1.3, 0, 0);
      tag.rotateY(yaw);
      tag.translate(x, y + 2 * HOOK.eye + HOOK.shank * 0.45, z);
      redParts.push(tag);
    }
    const zipParts = new Map<number, THREE.BufferGeometry[]>();
    for (const zl of zips) {
      if (zl.drawn === false) continue;
      const color = zl.color ?? THREAD_DRAW.zipColor;
      const list = zipParts.get(color) ?? [];
      zipParts.set(color, list);
      for (let i = 1; i < zl.points.length; i++) list.push(this.bar(zl.points[i - 1] as Vec3Tuple, zl.points[i] as Vec3Tuple, zl.radius));
    }
    this.merged(steelParts, steel, true);
    this.merged(redParts, red, true);
    for (const [color, parts] of zipParts) this.merged(parts, this.mat(new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.5 })), true);
    // The live line: a unit cylinder scaled from the paws to its tip each frame.
    const lineGeo = this.geo(new THREE.CylinderGeometry(1, 1, 1, 5, 1));
    this.line = new THREE.Mesh(lineGeo, this.mat(new THREE.MeshStandardMaterial({ color: THREAD_DRAW.color, roughness: 0.9, metalness: 0, emissive: THREAD_DRAW.glow })));
    this.line.name = 'thread_line_live';
    this.line.visible = false;
    this.line.frustumCulled = false;
    const loopGeo = this.geo(new THREE.TorusGeometry(HOOK.loop, HOOK.loopWire, 5, 12));
    this.loop = new THREE.Mesh(loopGeo, steel);
    this.loop.name = 'thread_line_loop';
    this.loop.visible = false;
    this.loop.castShadow = true;
    this.object.add(this.line, this.loop);
  }

  private mat<M extends THREE.Material>(m: M): M {
    this.mats.push(m);
    return m;
  }

  private geo<G extends THREE.BufferGeometry>(g: G): G {
    this.geos.push(g);
    return g;
  }

  private bar(a: Vec3Tuple, b: Vec3Tuple, r: number): THREE.BufferGeometry {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 6, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    return g;
  }

  private merged(parts: THREE.BufferGeometry[], mat: THREE.Material, cast: boolean): void {
    if (parts.length === 0) return;
    const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
    for (const g of parts) if (g.index) g.dispose();
    const m = flat.length === 1 ? (flat[0] as THREE.BufferGeometry) : mergeGeometries(flat, false);
    if (flat.length > 1) for (const g of flat) g.dispose();
    if (!m) return;
    this.geos.push(m);
    const mesh = new THREE.Mesh(m, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    this.object.add(mesh);
  }

  /** Per render frame: the line in flight or reeling back (from the paws to `to`) and the loop on a zip line, or nothing. */
  update(draw: ThreadDraw | null): void {
    this.a.set(...(draw?.from ?? [0, 0, 0]));
    this.b.set(...(draw?.to ?? [0, 0, 0]));
    this.d.copy(this.b).sub(this.a);
    const len = this.d.length();
    this.line.visible = !!draw && len > 0.005;
    if (this.line.visible) {
      this.line.position.copy(this.a).addScaledVector(this.d, 0.5);
      this.line.quaternion.setFromUnitVectors(this.up, this.d.multiplyScalar(1 / len));
      this.line.scale.set(THREAD_DRAW.radius, len, THREAD_DRAW.radius);
    }
    const lp = draw?.loop ?? null;
    this.loop.visible = lp !== null;
    if (lp) {
      // The ring hangs over the line: its axis along the line, its top on the line.
      this.d.set(...lp.dir).normalize();
      this.loop.quaternion.setFromUnitVectors(this.zAxis, this.d);
      this.loop.position.set(lp.at[0], lp.at[1] - HOOK.loop + HOOK.loopWire, lp.at[2]);
    }
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.geos.length = 0;
    this.mats.length = 0;
    this.object.clear();
  }
}
