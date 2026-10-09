import * as THREE from 'three';
import type { RatAnimator } from '../animator';
import type { RatModel } from '../ratModel';
import { SURFACE } from '../spine/surfaceFollow';
import { cornerFrame, cornerGround, type CornerDef } from './cornerCourse';

/**
 * Runs one corner course transition on a lab rat (P2-081) and measures it: every 60 Hz step the lead moves on along the
 * spine path, the hero is posed, and `measure` reads the joints (local rotation of every spine, neck and tail bone), the
 * hips' turn since the last step, and how far the skinned mesh (body, paws and feet, tail) is from the prop's surface.
 */
export class CornerRun {
  t = 0;
  readonly sStart: number;
  private readonly frame: ReturnType<typeof cornerFrame>;
  private readonly prevHips = new THREE.Quaternion();
  private havePrev = false;
  private readonly tmpQ = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();

  constructor(
    readonly def: CornerDef,
    readonly model: RatModel,
    readonly anim: RatAnimator,
  ) {
    this.frame = cornerFrame(def);
    const path = anim.surface.path(def.spec);
    this.sStart = path.nearest(def.lead.x * model.params.scale, def.lead.y * model.params.scale);
    anim.setGround(cornerGround(def));
    model.tailCollide = null;
    this.placeObject(this.sStart);
  }

  /** The lead's target arc length at the run's time. */
  sAt(t: number): number {
    return this.sStart + this.def.speed * t;
  }

  /** The model object at the surface point under the middle of the body (the feet point), turned to the plane. */
  private placeObject(sLead: number): void {
    const sc = this.model.params.scale;
    const path = this.anim.surface.path(this.def.spec);
    const p = path.at(sLead - SURFACE.leadZ * sc);
    const hs = SURFACE.spineHeight * sc;
    const f = this.frame;
    const o = this.model.object;
    o.position.copy(f.origin).addScaledVector(f.forward, p.x - p.nx * hs).addScaledVector(f.up, p.y - p.ny * hs);
    if (f.up.y > 0.99) o.rotation.set(0, Math.atan2(f.forward.x, f.forward.z), 0);
    else o.rotation.set(0, 0, 0);
  }

  /** Crest progress (0..1) while the lead goes over the edge, else null. */
  private crest(): number | null {
    const c = this.def.crest;
    if (!c) return null;
    const sc = this.model.params.scale;
    const path = this.anim.surface.path(this.def.spec);
    const se = path.nearest(c.edge.x * sc, c.edge.y * sc);
    const s = this.anim.surface.s;
    const u = (s - se - c.from * sc) / ((c.to - c.from) * sc);
    return u <= 0 || u >= 1 ? null : u;
  }

  step(dt: number): void {
    const follow = this.anim.surface;
    if (follow.active) this.placeObject(follow.s);
    this.model.object.updateMatrixWorld(true);
    const f = this.frame;
    this.anim.update(dt, {
      speed: follow.active ? this.anim.surface.follower(this.def.spec).speed : 0,
      forced: 'sneak',
      surface: { spec: this.def.spec, frame: { origin: f.origin, forward: f.forward, up: f.up }, s: this.sAt(this.t), weight: 1 },
      climb: this.def.climb ? { kind: 'wall' } : null,
      crest: this.crest(),
    });
    this.t += dt;
  }

  /** Signed distance (m) from a world point to the prop (plane solid), Infinity outside its width. */
  distance(p: THREE.Vector3): number {
    const f = this.frame;
    const dx = p.x - f.origin.x;
    const dy = p.y - f.origin.y;
    const dz = p.z - f.origin.z;
    const lat = dx * f.lateral.x + dy * f.lateral.y + dz * f.lateral.z;
    if (Math.abs(lat) > this.def.halfWidth) return Infinity;
    return this.def.spec.solid(dx * f.forward.x + dy * f.forward.y + dz * f.forward.z, dx * f.up.x + dy * f.up.y + dz * f.up.z);
  }

  /** One frame's numbers (degrees, meters). */
  measure(every = 3): CornerFrameStats {
    const m = this.model;
    m.object.updateMatrixWorld(true);
    const ang = (q: THREE.Quaternion): number => (2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180) / Math.PI;
    const sk = m.skeletonDef;
    let spine = 0;
    let spineBone = '';
    for (const n of sk.spine) {
      const a = ang(m.bone(n as Parameters<RatModel['bone']>[0]).quaternion);
      if (a > spine) {
        spine = a;
        spineBone = n;
      }
    }
    let neck = 0;
    for (const n of [...sk.neck, 'skull']) neck = Math.max(neck, ang(m.bone(n as Parameters<RatModel['bone']>[0]).quaternion));
    // Tail joints: the angle between consecutive verlet segments (a bone's quaternion also carries a twist the round
    // tube does not show); the root joint is the first segment against the pelvis' backward axis.
    const hq = m.bone('hips').getWorldQuaternion(this.tmpQ);
    let tail = 0;
    const tp = m.tail;
    const seg = (i: number): THREE.Vector3 => {
      const a = tp.point(i);
      const b = tp.point(i + 1);
      return new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
    };
    for (let i = 1; i < tp.n - 1; i++) tail = Math.max(tail, (seg(i - 1).angleTo(seg(i)) * 180) / Math.PI);
    const back = new THREE.Vector3(0, 0, -1).applyQuaternion(hq);
    const tailRoot = (back.angleTo(seg(0)) * 180) / Math.PI;
    const rootStep = this.havePrev ? (2 * Math.acos(Math.min(1, Math.abs(hq.dot(this.prevHips)))) * 180) / Math.PI : 0;
    this.prevHips.copy(hq);
    this.havePrev = true;
    const v = this.v;
    const pos = m.mesh.geometry.getAttribute('position');
    let worstRest = '';
    let worstG = Infinity;
    const part = (tags: string[], step: number): number => {
      let g = Infinity;
      for (const tag of tags) {
        const [a, b] = m.ranges[tag] ?? [0, 0];
        for (let i = a; i < b; i += step) {
          m.mesh.getVertexPosition(i, v);
          v.applyMatrix4(m.mesh.matrixWorld);
          const d = this.distance(v);
          if (d < g) g = d;
          if (d < worstG) {
            worstG = d;
            worstRest = `${tag} ${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
          }
        }
      }
      return g;
    };
    const fo = this.anim.surface.follower(this.def.spec);
    const bend = Math.abs(((fo.angle[0] as number) - fo.root + Math.PI * 3) % (Math.PI * 2) - Math.PI);
    return {
      t: this.t,
      spine,
      spineBone,
      neck,
      tail,
      tailRoot,
      rootStep,
      body: part(['body'], every),
      paws: part(['pawFL', 'pawFR', 'footHL', 'footHR'], 2),
      tailClear: part(['tail'], 2),
      bent: (bend * 180) / Math.PI,
      lag: this.sAt(this.t) - fo.s,
      limited: fo.raw.limited,
      weight: this.anim.surface.weight,
      worst: worstRest,
    };
  }
}

export interface CornerFrameStats {
  t: number;
  /** Largest local rotation of a spine bone, a neck or skull bone, a tail bone past the root, and the tail root (deg). */
  spine: number;
  spineBone: string;
  neck: number;
  tail: number;
  tailRoot: number;
  /** Hips turn since the last step (deg). */
  rootStep: number;
  /** Least distance (m) of the body fur, the paws and feet, and the tail to the prop's surface (negative inside). */
  body: number;
  paws: number;
  tailClear: number;
  /** Angle between the snout segment and the pelvis (deg): over 30 the body is bent across the corner. */
  bent: number;
  lag: number;
  limited: number;
  weight: number;
  /** The mesh point closest to (or deepest in) the surface: part and rest position (rig m). */
  worst: string;
}
