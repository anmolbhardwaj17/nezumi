import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import { installOccluderDither } from '../render/occluderDither';

/**
 * P6-051: what a gnaw weakens, drawn. A binding shows the steps of `gnawStage` (0 whole, 1 weakened, 2 nearly through) and
 * gives on `snap()`. One kit, so a Chapter 5 cage's lock string is the same rope as the lab's:
 *   lineBinding   rope, string or wire between two points: the middle thins in steps, fibres or copper strands stand out, on
 *                 the snap both ends whip back and hang
 *   boardBinding  a cardboard or wood door held by a strip: a gap opens in steps, on the snap the door swings open
 * The owner calls `setStage` from `Gnawable.onStage`, `snap` from `onDone`, `step` on the sim step. Nothing here reads input.
 */
export interface GnawBindingView {
  readonly object: THREE.Object3D;
  setStage(stage: number): void;
  snap(): void;
  step(dt: number): void;
  dispose(): void;
}

export interface LineStyle {
  radius: number;
  /** Outer colour (fibre, or a wire's sheath). */
  color: number;
  /** What shows at the cut: fibres in a paler shade, or bare copper. */
  core: number;
  roughness?: number;
  metal?: boolean;
}

export const LINE_STYLES = {
  rope: { radius: 0.005, color: 0x9a7b52, core: 0xc8a878 },
  string: { radius: 0.0018, color: 0xe2d6b8, core: 0xf2e8d0 },
  wire: { radius: 0.0034, color: 0x1f1f22, core: 0xc07a38, roughness: 0.45, metal: true },
} as const satisfies Record<string, LineStyle>;

/** The thin neck at the bite by stage (share of the radius). */
const NECK = [1, 0.62, 0.26] as const;
/** Fibres or strands standing out by stage. */
const FRAYS = [0, 5, 11] as const;
const NECK_LEN = 0.012;
/** Seconds of the whip back, and how far the ends droop (rad). */
const WHIP = { t: 0.34, droop: 1.15, over: 0.28, floor: 0.008 } as const;

const pos = (v: readonly number[]): THREE.Vector3 => new THREE.Vector3(v[0], v[1], v[2]);
/** A number in [0, 1) from an integer: the frays' fixed scatter. */
const scatter = (i: number): number => {
  const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
  return x - Math.floor(x);
};

const hinged = (len: number, r: number, mat: THREE.Material): { pivot: THREE.Group; mesh: THREE.Mesh } => {
  const g = new THREE.CylinderGeometry(r, r, len, 8, 1);
  g.translate(0, len / 2, 0);
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  const pivot = new THREE.Group();
  pivot.add(mesh);
  return { pivot, mesh };
};

/** A rope, string or wire from `a` to `b` (world), weakened at `at` (0..1 along it, the bite). */
export function lineBinding(a: Vec3Tuple, b: Vec3Tuple, style: LineStyle, at = 0.5): GnawBindingView {
  const root = new THREE.Group();
  root.name = 'gnaw_binding_line';
  const A = pos(a);
  const B = pos(b);
  const dir = new THREE.Vector3().subVectors(B, A);
  const total = dir.length();
  dir.normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: style.color, roughness: style.roughness ?? 0.95, metalness: 0 });
  const coreMat = new THREE.MeshStandardMaterial({ color: style.core, roughness: style.metal ? 0.35 : 0.9, metalness: style.metal ? 0.8 : 0 });
  const geos: THREE.BufferGeometry[] = [];
  const cut = A.clone().addScaledVector(dir, total * at);
  const lenA = total * at - NECK_LEN / 2;
  const lenB = total * (1 - at) - NECK_LEN / 2;
  const endA = hinged(lenA, style.radius, mat);
  const endB = hinged(lenB, style.radius, mat);
  endA.pivot.position.copy(A);
  endA.pivot.quaternion.setFromUnitVectors(up, dir);
  endB.pivot.position.copy(B);
  endB.pivot.quaternion.setFromUnitVectors(up, dir.clone().negate());
  geos.push(endA.mesh.geometry, endB.mesh.geometry);
  root.add(endA.pivot, endB.pivot);
  // The neck at the bite: a unit radius cylinder scaled by the stage, in the core's colour once it thins.
  const neckGeo = new THREE.CylinderGeometry(1, 1, NECK_LEN, 8, 1);
  geos.push(neckGeo);
  const neck = new THREE.Mesh(neckGeo, mat);
  neck.position.copy(cut);
  neck.quaternion.setFromUnitVectors(up, dir);
  neck.scale.set(style.radius, 1, style.radius);
  root.add(neck);
  // Fibres or bare strands, around the neck, each a short stick leaning out along the line.
  const frayGeo = new THREE.CylinderGeometry(0.00035, 0.0006, 1, 4, 1);
  frayGeo.translate(0, 0.5, 0);
  geos.push(frayGeo);
  const frays: THREE.Mesh[] = [];
  const side = new THREE.Vector3(1, 0, 0).cross(dir);
  if (side.lengthSq() < 1e-4) side.set(0, 0, 1).cross(dir);
  side.normalize();
  for (let i = 0; i < (FRAYS[2] as number); i++) {
    const f = new THREE.Mesh(frayGeo, coreMat);
    const ang = i * 2.399 + scatter(i);
    const out = side.clone().applyAxisAngle(dir, ang);
    const along = (scatter(i + 40) - 0.5) * NECK_LEN * 1.3;
    const lean = out.clone().addScaledVector(dir, (scatter(i + 80) - 0.5) * 1.6).normalize();
    f.position.copy(cut).addScaledVector(dir, along).addScaledVector(out, style.radius * 0.5);
    f.quaternion.setFromUnitVectors(up, lean);
    f.scale.y = style.radius * 1.2 + 0.0035 + scatter(i + 120) * 0.004;
    f.visible = false;
    frays.push(f);
    root.add(f);
  }
  installOccluderDither(root);
  let stage = 0;
  let whip = -1;
  const show = (s: number): void => {
    stage = s;
    const k = NECK[Math.min(2, s)] as number;
    neck.scale.set(style.radius * k, 1, style.radius * k);
    neck.material = s > 0 ? coreMat : mat;
    const n = FRAYS[Math.min(2, s)] as number;
    frays.forEach((f, i) => {
      f.visible = i < n;
    });
  };
  return {
    object: root,
    setStage: show,
    snap(): void {
      if (whip >= 0) return;
      whip = 0;
      neck.visible = false;
      // The burst (`gnawSnapBurst`) carries the torn fibres off.
      for (const f of frays) f.visible = false;
    },
    step(dt: number): void {
      if (whip < 0 || whip >= WHIP.t * 2) return;
      whip += dt;
      const t = Math.min(1, whip / WHIP.t);
      // The ends fly back past their hanging angle and settle.
      const ease = 1 - Math.pow(1 - t, 3);
      const over = WHIP.over * Math.sin(t * Math.PI) * (1 - t);
      const axis = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, -1, 0));
      if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
      axis.normalize();
      // Each end droops until its tip rests on the floor (a long end only a little), never through it.
      const drop = (y: number, len: number): number => Math.min(WHIP.droop, Math.asin(Math.min(1, Math.max(0, y - WHIP.floor) / len)));
      endA.pivot.quaternion.setFromUnitVectors(up, dir.clone().applyAxisAngle(axis, drop(A.y, lenA) * ease + over));
      endB.pivot.quaternion.setFromUnitVectors(up, dir.clone().negate().applyAxisAngle(axis, -drop(B.y, lenB) * ease - over));
    },
    dispose(): void {
      root.removeFromParent();
      for (const g of geos) g.dispose();
      mat.dispose();
      coreMat.dispose();
    },
    get stage(): number {
      return stage;
    },
  } as GnawBindingView & { stage: number };
}

/** Gap across the strip by stage (m). */
const GAP = [0, 0.006, 0.016] as const;
/** The door's swing on the snap (s, rad). */
const SWING = { t: 0.5, angle: 1.75, settle: 0.12 } as const;
/** The strip across the seam: its height (m) and how far it runs each side of the seam. */
const STRIP = { h: 0.03, run: 0.05, foot: 0.03 } as const;

/**
 * A cardboard or wood door `w` wide and `h` tall in a dark opening, hinged down one side, held shut by a strip across the seam
 * at its other side. `at`: the opening's top middle (world); the door faces `yaw`, its seam at local +x. Chewing opens a jagged
 * gap in the strip at the seam (`boardBite`); on the snap the door swings open.
 */
export function boardBinding(at: Vec3Tuple, yaw: number, w: number, h: number, color = 0x9b7a50): GnawBindingView {
  const root = new THREE.Group();
  root.name = 'gnaw_binding_board';
  root.position.set(...at);
  root.rotation.y = yaw;
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const edge = new THREE.MeshStandardMaterial({ color: 0xc8ad80, roughness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0c0a08, roughness: 1 });
  const geos: THREE.BufferGeometry[] = [];
  const T = 0.004;
  // The dark opening behind the door.
  const holeGeo = new THREE.BoxGeometry(w, h, 0.002);
  holeGeo.translate(0, -h / 2, -0.002);
  geos.push(holeGeo);
  root.add(new THREE.Mesh(holeGeo, dark));
  // The door, hinged at local -x.
  const hinge = new THREE.Group();
  hinge.position.set(-w / 2, 0, T / 2);
  root.add(hinge);
  const doorGeo = new THREE.BoxGeometry(w, h, T);
  doorGeo.translate(w / 2, -h / 2, 0);
  geos.push(doorGeo);
  const door = new THREE.Mesh(doorGeo, mat);
  door.castShadow = true;
  hinge.add(door);
  // The strip: one half on the door, one on the wall past the seam.
  const y = -h + STRIP.foot + STRIP.h / 2;
  const stripGeo = new THREE.BoxGeometry(STRIP.run, STRIP.h, 0.002);
  geos.push(stripGeo);
  const onDoor = new THREE.Mesh(stripGeo, edge);
  const onWall = new THREE.Mesh(stripGeo, edge);
  hinge.add(onDoor);
  root.add(onWall);
  const place = (g: number): void => {
    onDoor.position.set(w - STRIP.run / 2 - g / 2, y, T / 2 + 0.001);
    onWall.position.set(w / 2 + STRIP.run / 2 + g / 2, y, T + 0.001);
  };
  place(0);
  // Torn teeth on the strip's ends: small boxes along each edge of the gap.
  const toothGeo = new THREE.BoxGeometry(0.0035, 0.0045, 0.002);
  geos.push(toothGeo);
  const teeth: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(toothGeo, edge);
    m.visible = false;
    teeth.push(m);
    (i % 2 === 0 ? hinge : root).add(m);
  }
  installOccluderDither(root);
  let swing = -1;
  const show = (s: number): void => {
    const g = GAP[Math.min(2, s)] as number;
    place(g);
    teeth.forEach((m, i) => {
      const row = y - STRIP.h / 2 + 0.003 + (i >> 1) * (STRIP.h / 4);
      m.visible = s > 0;
      const jag = scatter(i) * 0.0025;
      if (i % 2 === 0) m.position.set(w - g / 2 + jag, row, T / 2 + 0.001);
      else m.position.set(w / 2 + g / 2 - jag, row, T + 0.001);
    });
  };
  return {
    object: root,
    setStage: show,
    snap(): void {
      if (swing < 0) swing = 0;
    },
    step(dt: number): void {
      if (swing < 0 || swing >= SWING.t * 2) return;
      swing += dt;
      const t = Math.min(1, swing / SWING.t);
      hinge.rotation.y = -SWING.angle * (t * t * (3 - 2 * t)) - SWING.settle * Math.sin(t * Math.PI) * (1 - t);
    },
    dispose(): void {
      root.removeFromParent();
      for (const x of geos) x.dispose();
      mat.dispose();
      edge.dispose();
      dark.dispose();
    },
  };
}
