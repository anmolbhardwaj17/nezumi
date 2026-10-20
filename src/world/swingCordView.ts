import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import { CORD_DRAW, type SwingCord } from '../systems/swing';

/**
 * Drawn swing cords (P2-063). Render only: each cord is a rope of points (a verlet chain, render clock) pinned at its
 * pivot; while the rat holds it the part above the paws runs straight from the pivot to the paws (it carries the rat),
 * bends at the paws down to the hind feet, and the rest hangs free from there and trails the swing. The chain goes on
 * swinging after a release and settles. Each frame the chain is smoothed (centripetal Catmull-Rom) into a fixed tube
 * mesh, so the cord bends round the rat as one smooth curve. A cord made at run time (a hook's line) is `add`ed.
 */

/** Chain spacing (m), drawn rings along a cord, sides of the tube, render gravity (m/s2), damping per 1/120 s, iterations. */
const CHAIN = { seg: 0.03, rings: 48, sides: 6, gravity: 9.81, damp: 0.985, iters: 10, sub: 1 / 120 } as const;

interface Grip {
  id: string;
  paws: Vec3Tuple;
  feet: Vec3Tuple;
  d: number;
}

class CordRope {
  readonly mesh: THREE.Mesh;
  readonly knot: THREE.Mesh;
  private readonly n: number;
  private readonly seg: number;
  private readonly p: THREE.Vector3[];
  private readonly q: THREE.Vector3[];
  private readonly pinned: boolean[];
  private readonly drawPts: THREE.Vector3[] = [];
  private readonly pool: THREE.Vector3[] = [];
  private readonly curve = new THREE.CatmullRomCurve3([], false, 'centripetal');
  private readonly pos: Float32Array;
  private readonly nrm: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly t = new THREE.Vector3();
  private readonly nPrev = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly ring: THREE.Vector3[] = [];
  held = false;

  constructor(
    readonly cord: SwingCord,
    material: THREE.Material,
  ) {
    this.n = Math.max(4, Math.ceil(cord.length / CHAIN.seg));
    this.seg = cord.length / this.n;
    const [px, py, pz] = cord.pivot;
    this.p = Array.from({ length: this.n + 1 }, (_, i) => new THREE.Vector3(px, py - i * this.seg, pz));
    this.q = this.p.map((v) => v.clone());
    this.pinned = this.p.map(() => false);
    for (let i = 0; i < CHAIN.rings; i++) this.ring.push(new THREE.Vector3());
    const R = CHAIN.rings;
    const S = CHAIN.sides;
    this.pos = new Float32Array(R * S * 3);
    this.nrm = new Float32Array(R * S * 3);
    const idx: number[] = [];
    for (let i = 0; i < R - 1; i++)
      for (let j = 0; j < S; j++) {
        const a = i * S + j;
        const b = i * S + ((j + 1) % S);
        const c = (i + 1) * S + j;
        const d = (i + 1) * S + ((j + 1) % S);
        idx.push(a, c, b, b, c, d);
      }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.name = `swing_cord:${cord.id}`;
    this.mesh.frustumCulled = false;
    const r = cord.radius ?? CORD_DRAW.radius;
    // P3-017: a line thinner than 2.5 mm (the Thread-Line's fishing line) neither casts nor takes shadows: on a tube that
    // thin the shadow map only speckles it dark.
    const shadows = r >= 0.0025;
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = shadows;
    this.knot = new THREE.Mesh(new THREE.SphereGeometry(r * 2.8, 8, 6), material);
    this.knot.name = `swing_cord_knot:${cord.id}`;
    this.knot.castShadow = shadows;
    this.build();
  }

  /** Steps the chain `dt` s (render clock) with the grip (or none) and redraws the tube. */
  update(dt: number, grip: Grip | null): void {
    this.held = grip !== null;
    const steps = Math.min(8, Math.max(1, Math.ceil(dt / CHAIN.sub - 1e-9)));
    const h = dt > 0 ? dt / steps : 0;
    for (let k = 0; k < steps; k++) this.step(h, grip);
    this.build(grip);
  }

  /** Where the arc length `s` (m from the pivot) is on the held cord's straight and bent part. */
  private onGrip(s: number, g: Grip, out: THREE.Vector3): THREE.Vector3 {
    const [px, py, pz] = this.cord.pivot;
    const pa = g.paws;
    const up = Math.hypot(pa[0] - px, pa[1] - py, pa[2] - pz);
    if (s <= up || up < 1e-6) {
      const k = up > 1e-6 ? s / up : 0;
      return out.set(px + (pa[0] - px) * k, py + (pa[1] - py) * k, pz + (pa[2] - pz) * k);
    }
    const f = g.feet;
    const low = Math.hypot(f[0] - pa[0], f[1] - pa[1], f[2] - pa[2]);
    const k = low > 1e-6 ? Math.min(1, (s - up) / low) : 1;
    return out.set(pa[0] + (f[0] - pa[0]) * k, pa[1] + (f[1] - pa[1]) * k, pa[2] + (f[2] - pa[2]) * k);
  }

  /** The held length: pivot to paws, paws to hind feet (m). */
  private heldLength(g: Grip): number {
    const [px, py, pz] = this.cord.pivot;
    const pa = g.paws;
    const f = g.feet;
    return Math.hypot(pa[0] - px, pa[1] - py, pa[2] - pz) + Math.hypot(f[0] - pa[0], f[1] - pa[1], f[2] - pa[2]);
  }

  private step(h: number, g: Grip | null): void {
    const [px, py, pz] = this.cord.pivot;
    const hold = g ? Math.min(this.cord.length, this.heldLength(g)) : 0;
    // Verlet for the free points; pinned points move to their place (their last place kept, so a release carries on).
    for (let i = 0; i <= this.n; i++) {
      const p = this.p[i] as THREE.Vector3;
      const q = this.q[i] as THREE.Vector3;
      const s = i * this.seg;
      const pin = i === 0 || (g !== null && s <= hold + 1e-9);
      this.pinned[i] = pin;
      if (pin) {
        q.copy(p);
        if (i === 0) p.set(px, py, pz);
        else if (g) this.onGrip(s, g, p);
        continue;
      }
      if (h <= 0) continue;
      this.tmp.copy(p).sub(q).multiplyScalar(CHAIN.damp);
      q.copy(p);
      p.add(this.tmp);
      p.y -= CHAIN.gravity * h * h;
    }
    for (let it = 0; it < CHAIN.iters; it++) {
      for (let i = 0; i < this.n; i++) {
        const a = this.p[i] as THREE.Vector3;
        const b = this.p[i + 1] as THREE.Vector3;
        const pa = this.pinned[i] as boolean;
        const pb = this.pinned[i + 1] as boolean;
        if (pa && pb) continue;
        this.tmp.copy(b).sub(a);
        const len = this.tmp.length();
        if (len < 1e-9) continue;
        const diff = (len - this.seg) / len;
        if (pa) b.addScaledVector(this.tmp, -diff);
        else if (pb) a.addScaledVector(this.tmp, diff);
        else {
          a.addScaledVector(this.tmp, diff * 0.5);
          b.addScaledVector(this.tmp, -diff * 0.5);
        }
      }
    }
  }

  /** The tube: the chain (held: the exact pivot, paws and hind feet with it) smoothed into `CHAIN.rings` rings. */
  private build(g: Grip | null = null): void {
    const pts = this.drawPts;
    pts.length = 0;
    let used = 0;
    const take = (x: number, y: number, z: number): THREE.Vector3 => {
      let v = this.pool[used];
      if (!v) this.pool.push((v = new THREE.Vector3()));
      used++;
      return v.set(x, y, z);
    };
    const hold = g ? Math.min(this.cord.length, this.heldLength(g)) : 0;
    const pawS = g ? Math.hypot(g.paws[0] - this.cord.pivot[0], g.paws[1] - this.cord.pivot[1], g.paws[2] - this.cord.pivot[2]) : 0;
    let pawsIn = false;
    let feetIn = false;
    for (let i = 0; i <= this.n; i++) {
      const s = i * this.seg;
      if (g && !pawsIn && s >= pawS) {
        if (s - pawS > 1e-4) pts.push(take(...g.paws));
        pawsIn = true;
      }
      if (g && !feetIn && s >= hold && hold < this.cord.length) {
        if (s - hold > 1e-4) pts.push(take(...g.feet));
        feetIn = true;
      }
      const q = this.p[i] as THREE.Vector3;
      pts.push(take(q.x, q.y, q.z));
    }
    this.curve.points = pts;
    this.curve.updateArcLengths();
    const R = CHAIN.rings;
    const S = CHAIN.sides;
    const r = this.cord.radius ?? CORD_DRAW.radius;
    for (let i = 0; i < R; i++) this.curve.getPointAt(i / (R - 1), this.ring[i] as THREE.Vector3);
    for (let i = 0; i < R; i++) {
      const c = this.ring[i] as THREE.Vector3;
      const a = this.ring[Math.max(0, i - 1)] as THREE.Vector3;
      const z = this.ring[Math.min(R - 1, i + 1)] as THREE.Vector3;
      this.t.copy(z).sub(a);
      if (this.t.lengthSq() < 1e-12) this.t.set(0, -1, 0);
      this.t.normalize();
      // Parallel transport of the ring's normal down the cord (no twist), started off the first tangent.
      if (i === 0) this.nPrev.set(1, 0, 0).addScaledVector(this.t, -this.t.x);
      else this.nPrev.addScaledVector(this.t, -this.nPrev.dot(this.t));
      if (this.nPrev.lengthSq() < 1e-10) this.nPrev.set(0, 0, 1).addScaledVector(this.t, -this.t.z);
      this.nPrev.normalize();
      this.b.crossVectors(this.t, this.nPrev);
      for (let j = 0; j < S; j++) {
        const ang = (j / S) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const nx = this.nPrev.x * ca + this.b.x * sa;
        const ny = this.nPrev.y * ca + this.b.y * sa;
        const nz = this.nPrev.z * ca + this.b.z * sa;
        const o = (i * S + j) * 3;
        this.pos[o] = c.x + nx * r;
        this.pos[o + 1] = c.y + ny * r;
        this.pos[o + 2] = c.z + nz * r;
        this.nrm[o] = nx;
        this.nrm[o + 1] = ny;
        this.nrm[o + 2] = nz;
      }
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('normal') as THREE.BufferAttribute).needsUpdate = true;
    this.knot.position.copy(this.ring[R - 1] as THREE.Vector3);
  }

  /** The free end (world m). */
  end(): Vec3Tuple {
    const e = this.p[this.n] as THREE.Vector3;
    return [e.x, e.y, e.z];
  }

  dispose(): void {
    this.geo.dispose();
    this.knot.geometry.dispose();
  }
}

export class SwingCordView {
  readonly object = new THREE.Group();
  private readonly ropes = new Map<string, CordRope>();
  private readonly materials = new Map<string, THREE.Material>();

  constructor(cords: readonly SwingCord[] = []) {
    this.object.name = 'swing_cords';
    for (const c of cords) this.add(c);
  }

  private materialFor(color: number, glow = 0): THREE.Material {
    const key = `${color}:${glow}`;
    let m = this.materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, emissive: glow });
      this.materials.set(key, m);
    }
    return m;
  }

  /** Draws a cord (a region's, or one made at run time). Replaces a cord of the same id. */
  add(c: SwingCord): void {
    this.remove(c.id);
    const rope = new CordRope(c, this.materialFor(c.color ?? CORD_DRAW.color, c.glow ?? 0));
    this.ropes.set(c.id, rope);
    this.object.add(rope.mesh, rope.knot);
  }

  remove(id: string): void {
    const r = this.ropes.get(id);
    if (!r) return;
    this.object.remove(r.mesh, r.knot);
    r.dispose();
    this.ropes.delete(id);
  }

  /** Per render frame (`dt` s of the render clock): the cord the rat holds bends at its paws and hind feet. */
  update(dt: number, grip: Grip | null): void {
    for (const [id, r] of this.ropes) r.update(dt, grip && grip.id === id ? grip : null);
  }

  /** Debug read: every drawn cord, whether it is held and where its free end is. */
  info(): Array<{ id: string; held: boolean; end: Vec3Tuple }> {
    return [...this.ropes.values()].map((r) => ({ id: r.cord.id, held: r.held, end: r.end() }));
  }

  dispose(): void {
    for (const r of this.ropes.values()) r.dispose();
    this.ropes.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.object.clear();
  }
}
