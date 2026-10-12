import * as THREE from 'three';
import { contactWorld, LegSolver, legDefs, type LegBones, type LegDef } from './footIk';
import type { RatModel } from './ratModel';

/**
 * Pole wrap (P2-062, GAME.md "Spine in moves": the body follows poles; the P2-056 verifier saw the body hang beside a
 * pole with its paws on the near side only). After the climb pose, the surface follow and its feet, every paw and foot
 * is put on the pole's round surface past its side, so the limbs close round it from both sides like hands round a
 * broom handle: each contact keeps its height along the axis (the climb clip's hand over hand steps) and goes to the
 * angle `wrap` from the pole's near line (0 on the line toward the rat, 90 degrees at the pole's side), on the leg's own
 * side. A thick pole (a drain pipe) cannot be held round: there the paws spread over its front no wider than `span`
 * apart, like on a wall. Solved with the P2-054 leg solver (heel and palm on the surface's normal, toes up the pole).
 */
export const POLE_WRAP = {
  /** Contact angle from the near line (rad) on a thin pole: front paws, hind feet. */
  wrapFront: (118 * Math.PI) / 180,
  wrapHind: (106 * Math.PI) / 180,
  /** Half the widest paw spread (m at scale 1) on a pole too thick to wrap. */
  span: 0.024,
  /** No contact goes nearer the near line than this (rad): a leg too short for more holds the pole's front. */
  least: (35 * Math.PI) / 180,
  /** Share of a leg's length (upper plus lower bone) its joint may reach to the wrist or heel. */
  reach: 0.97,
  /** The paw's fingers and the hind toes turn this far (rad) from straight up the pole round it toward its far side. */
  fingersRound: (70 * Math.PI) / 180,
  toesRound: (45 * Math.PI) / 180,
} as const;

/** The contact angle (rad) for a pole of radius `r` (m) and a paw spread limit `span` (m): wrapped when thin, spread on a thick one. */
export function wrapAngle(r: number, wrap: number, span: number): number {
  if (r <= span) return wrap;
  const a = Math.asin(Math.min(1, span / r));
  // Between span and span / 0.7 the angle eases from the wrap down to the spread, no jump at r = span.
  const k = Math.min(1, Math.max(0, (span / r - 0.7) / 0.3));
  return a + (wrap - a) * k * k * (3 - 2 * k);
}

export class PoleWrap {
  private readonly legs: LegDef[];
  private readonly bones: LegBones[];
  private readonly solver = new LegSolver();
  private readonly v = Array.from({ length: 8 }, () => new THREE.Vector3());
  /** After `apply`: each contact's angle round the pole from the near line (rad, + on its own side), for probes. */
  readonly angles = [0, 0, 0, 0];

  constructor(private readonly model: RatModel) {
    this.legs = legDefs(model.skeletonDef);
    this.bones = this.legs.map((d) => ({
      upper: model.bone(d.upper as Parameters<RatModel['bone']>[0]),
      lower: model.bone(d.lower as Parameters<RatModel['bone']>[0]),
      end: model.bone(d.end as Parameters<RatModel['bone']>[0]),
      toes: d.toes ? model.bone(d.toes as Parameters<RatModel['bone']>[0]) : null,
    }));
  }

  /**
   * Wraps the limbs round a pole whose axis runs through `axis` along `up` (world, unit), radius `r` (m), blended by
   * `weight`. The rat is on the side of the axis its object origin (the feet point) is on.
   */
  apply(axis: THREE.Vector3, up: THREE.Vector3, r: number, weight: number): void {
    if (weight <= 1e-4) return;
    const model = this.model;
    const sc = model.params.scale;
    const [C, N0, L, P, Nn, F, tmp, J] = this.v as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    model.object.updateMatrixWorld(true);
    // Near direction: from the axis out to the feet point, square to the axis; the rat's left is N0 x up.
    model.object.getWorldPosition(N0).sub(axis);
    N0.addScaledVector(up, -N0.dot(up));
    if (N0.lengthSq() < 1e-10) return;
    N0.normalize();
    L.crossVectors(N0, up).normalize();
    for (let i = 0; i < this.legs.length; i++) {
      const def = this.legs[i] as LegDef;
      const b = this.bones[i] as LegBones;
      const side = def.upper.endsWith('L') ? 1 : -1;
      contactWorld(def, b.end, C);
      b.upper.getWorldPosition(J);
      // The clip's height along the pole (its hand over hand steps).
      tmp.copy(C).sub(axis);
      const t = tmp.dot(up);
      const most = wrapAngle(r, def.front ? POLE_WRAP.wrapFront : POLE_WRAP.wrapHind, POLE_WRAP.span * sc);
      // The widest angle round the pole this leg reaches (its wrist or heel within the leg's length of its joint).
      const reach = (def.L1 + def.L2) * sc * POLE_WRAP.reach;
      const tilt = def.front ? POLE_WRAP.fingersRound : POLE_WRAP.toesRound;
      let phi = most;
      for (; phi > POLE_WRAP.least; phi -= 0.035) {
        this.frame(phi, side, N0, L, up, tilt, Nn, F);
        P.copy(axis).addScaledVector(up, t).addScaledVector(Nn, r);
        // Wrist (heel): back from the contact along the paw, up off the surface by the contact's height.
        tmp.copy(P).addScaledVector(Nn, (def.contactY - def.contact.y) * sc).addScaledVector(F, -def.contact.z * sc);
        if (tmp.distanceTo(J) <= reach) break;
      }
      this.frame(phi, side, N0, L, up, tilt, Nn, F);
      P.copy(axis).addScaledVector(up, t).addScaledVector(Nn, r);
      this.angles[i] = phi;
      this.solver.solve(def, b, { pos: P, normal: Nn, yaw: 0, fwd: F, lift: 0, stance: true }, weight);
      model.rig.updateMatrixWorld(true);
    }
  }

  /**
   * The contact's frame at angle `phi` round the pole on `side`: `n` the surface normal there, `f` the paw's forward, up
   * the pole turned `tilt` rad round it toward the far side (fingers and toes curl round the pole, not straight up it).
   */
  private frame(phi: number, side: number, N0: THREE.Vector3, L: THREE.Vector3, up: THREE.Vector3, tilt: number, n: THREE.Vector3, f: THREE.Vector3): void {
    n.copy(N0).multiplyScalar(Math.cos(phi)).addScaledVector(L, side * Math.sin(phi));
    // Round the pole toward the far side: d n / d phi.
    f.copy(N0).multiplyScalar(-Math.sin(phi)).addScaledVector(L, side * Math.cos(phi));
    f.multiplyScalar(Math.sin(tilt)).addScaledVector(up, Math.cos(tilt)).normalize();
  }
}
