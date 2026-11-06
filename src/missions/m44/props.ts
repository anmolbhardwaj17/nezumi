import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../core/events';
import type { ColliderDesc } from '../../physics/colliders';
import { boxFromBounds } from '../../physics/colliders';
import { lineBinding, LINE_STYLES, type GnawBindingView } from '../../world/gnawBinding';
import { FUSE, TRAP } from './data';

type Box = [Vec3Tuple, Vec3Tuple];
interface Prop {
  object: THREE.Object3D;
  dispose(): void;
}

/** Boxes on one material, merged into one mesh under `root` (a prop stays a draw call). */
function boxes(root: THREE.Object3D, list: readonly Box[], mat: THREE.Material, geos: THREE.BufferGeometry[]): void {
  const parts = list.map(([a, b]) => {
    const g = new THREE.BoxGeometry(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2]));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    return g;
  });
  const merged = mergeGeometries(parts) as THREE.BufferGeometry;
  for (const g of parts) g.dispose();
  geos.push(merged);
  const m = new THREE.Mesh(merged, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  root.add(m);
}

const WIRE = 0.0035;

/** A wire cage's bars between two corners on a plane of constant axis `fix` (x or z), every `gap` m both ways. */
function bars(a: Vec3Tuple, b: Vec3Tuple, gap: number): Box[] {
  const out: Box[] = [];
  const fixZ = Math.abs(a[2] - b[2]) < 1e-6;
  const span = fixZ ? Math.abs(b[0] - a[0]) : Math.abs(b[2] - a[2]);
  const h = b[1] - a[1];
  const n = Math.max(1, Math.round(span / gap));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = fixZ ? a[0] + (b[0] - a[0]) * t : a[0];
    const z = fixZ ? a[2] : a[2] + (b[2] - a[2]) * t;
    out.push([[x - WIRE, a[1], z - WIRE], [x + WIRE, b[1], z + WIRE]]);
  }
  const m = Math.max(1, Math.round(h / gap));
  for (let j = 0; j <= m; j++) {
    const y = a[1] + (h * j) / m;
    out.push(fixZ ? [[Math.min(a[0], b[0]), y - WIRE, a[2] - WIRE], [Math.max(a[0], b[0]), y + WIRE, a[2] + WIRE]] : [[a[0] - WIRE, y - WIRE, Math.min(a[2], b[2])], [a[0] + WIRE, y + WIRE, Math.max(a[2], b[2])]]);
  }
  return out;
}

/** The field trap's body for the rat and the camera: a rat stands off it, the camera's rays pass (it is wire). */
export function trapColliders(): ColliderDesc[] {
  const t = TRAP;
  return [boxFromBounds([t.x - t.w / 2, 0, t.z - t.d / 2], [t.x + t.w / 2, t.h, t.z + t.d / 2], { tag: 'm44_trap', surface: 'metal', group: 'item' })];
}

export interface TrapView extends Prop {
  string: GnawBindingView;
  /** The door swings out (`instant`: a restart past it). */
  open(instant?: boolean): void;
  step(dt: number): void;
}

/**
 * The last cage: a Kujo field trap on the aisle floor, olive steel frame, wire sides, a tin floor, its long door to the aisle hung
 * from the top rail and tied down to the frame with string (`lineBinding`, the same string as the lab's). P6-051's rule: what
 * holds a rat is drawn, frays in steps and whips back.
 */
export function buildTrap(bite: Vec3Tuple): TrapView {
  const t = TRAP;
  const root = new THREE.Group();
  root.name = 'm44_trap';
  const steel = new THREE.MeshStandardMaterial({ color: 0x6c7a58, roughness: 0.55, metalness: 0.35 });
  const wire = new THREE.MeshStandardMaterial({ color: 0xc4cbc8, roughness: 0.4, metalness: 0.7 });
  const geos: THREE.BufferGeometry[] = [];
  const x0 = t.x - t.w / 2;
  const x1 = t.x + t.w / 2;
  const z0 = t.z - t.d / 2;
  const z1 = t.z + t.d / 2;
  const F = 0.012;
  const frame: Box[] = [
    [[x0, 0, z0], [x1, 0.006, z1]],
    [[x0, t.h - F, z0], [x1, t.h, z0 + F]],
    [[x0, t.h - F, z1 - F], [x1, t.h, z1]],
    [[x0, t.h - F, z0], [x0 + F, t.h, z1]],
    [[x1 - F, t.h - F, z0], [x1, t.h, z1]],
    ...[x0, x1 - F].flatMap((x): Box[] => [
      [[x, 0, z0], [x + F, t.h, z0 + F]],
      [[x, 0, z1 - F], [x + F, t.h, z1]],
    ]),
  ];
  boxes(root, frame, steel, geos);
  boxes(root, [...bars([x0, 0.01, z0], [x1, t.h, z0], 0.05), ...bars([x0, 0.01, z0], [x0, t.h, z1], 0.05), ...bars([x1, 0.01, z0], [x1, t.h, z1], 0.05), ...bars([x0, t.h, z0], [x1, t.h, z0], 0.05)], wire, geos);
  // The top's wire, along x.
  const top: Box[] = [];
  for (let z = z0 + 0.05; z < z1; z += 0.05) top.push([[x0, t.h - WIRE, z - WIRE], [x1, t.h + WIRE, z + WIRE]]);
  boxes(root, top, wire, geos);
  // The door: its own group, hung from the top rail on the aisle side (a live trap's door), it swings in and up under the trap's top, clear of the rats and the lens.
  const door = new THREE.Group();
  const py = t.h - F;
  door.position.set(x0 + F, py, z1 - F / 2);
  const dw = x1 - x0 - 2 * F;
  const dh = py - 0.012;
  boxes(door, [[[0, -dh, -F / 2], [F, 0, F / 2]], [[dw - F, -dh, -F / 2], [dw, 0, F / 2]], [[0, -dh, -F / 2], [dw, -dh + F, F / 2]], [[0, -F, -F / 2], [dw, 0, F / 2]]], steel, geos);
  boxes(door, bars([F, -dh + F, 0], [dw - F, -F, 0], 0.045), wire, geos);
  root.add(door);
  // The string: from the door's free post round to the frame.
  const string = lineBinding([bite[0] - 0.06, bite[1], bite[2]], [x1 - 0.002, bite[1] + 0.01, bite[2]], { ...LINE_STYLES.string, radius: 0.0026 });
  root.add(string.object);
  let swing = -1;
  const OPEN = 1.5;
  const T = 0.5;
  return {
    object: root,
    string,
    open(instant = false): void {
      if (swing >= 0) return;
      swing = instant ? T : 0;
      if (instant) {
        door.rotation.x = OPEN;
        string.object.visible = false;
      }
    },
    step(dt: number): void {
      string.step(dt);
      if (swing < 0 || swing >= T) return;
      swing = Math.min(T, swing + dt);
      const k = swing / T;
      door.rotation.x = OPEN * (k * k * (3 - 2 * k));
    },
    dispose(): void {
      root.removeFromParent();
      string.dispose();
      for (const g of geos) g.dispose();
      steel.dispose();
      wire.dispose();
    },
  };
}

export interface FuseView extends Prop {
  cable: GnawBindingView;
  /** The box arcs for good: the lamp goes from green to a stuttering red. */
  blow(instant?: boolean): void;
  step(dt: number): void;
}

/**
 * The hall's power box on the south wall: grey steel, a yellow hazard stripe, a green lamp, a conduit down to the floor and the fat cable
 * along the wall's foot into it (`lineBinding` wire: the same bite as the office's three).
 */
export function buildFuseBox(biteAt: Vec3Tuple): FuseView {
  const f = FUSE;
  const root = new THREE.Group();
  root.name = 'm44_fuse_box';
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a9398, roughness: 0.5, metalness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a4046, roughness: 0.6, metalness: 0.4 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0xc8a820, roughness: 0.7 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0x0a2a10, emissive: 0x30ff60, emissiveIntensity: 2.4, roughness: 0.4 });
  const geos: THREE.BufferGeometry[] = [];
  const z = f.z;
  const x0 = f.x - f.w / 2;
  const x1 = f.x + f.w / 2;
  const y1 = f.y0 + f.h;
  boxes(root, [[[x0, f.y0, z], [x1, y1, z + f.d]]], steel, geos);
  boxes(root, [[[x0 + 0.02, y1 - 0.05, z + f.d], [x1 - 0.02, y1 - 0.03, z + f.d + 0.002]], [[f.x - 0.03, f.y0 - 0.2, z + 0.02], [f.x + 0.03, f.y0, z + 0.07]]], stripe === null ? steel : dark, geos);
  boxes(root, [[[x0 + 0.02, f.y0 + 0.02, z + f.d], [x1 - 0.02, f.y0 + 0.05, z + f.d + 0.002]]], stripe, geos);
  const lampGeo = new THREE.SphereGeometry(0.012, 10, 8);
  geos.push(lampGeo);
  const bulb = new THREE.Mesh(lampGeo, lamp);
  bulb.position.set(x1 - 0.04, y1 - 0.09, z + f.d + 0.004);
  root.add(bulb);
  const cable = lineBinding([f.x + 0.42, biteAt[1], biteAt[2]], [f.x + 0.0, biteAt[1], biteAt[2]], { ...LINE_STYLES.wire, radius: 0.0062, color: 0x1e2226 }, 0.34);
  root.add(cable.object);
  let blown = false;
  let t = 0;
  return {
    object: root,
    cable,
    blow(instant = false): void {
      if (blown) return;
      blown = true;
      lamp.emissive.setHex(0xff3018);
      if (instant) cable.object.visible = false;
    },
    step(dt: number): void {
      cable.step(dt);
      if (!blown) return;
      t += dt;
      // A stutter on the sim clock, no flash: under the photosensitive rule's 3 a second.
      lamp.emissiveIntensity = Math.floor(t * 2.4) % 2 === 0 ? 2.2 : 0.5;
    },
    dispose(): void {
      root.removeFromParent();
      cable.dispose();
      for (const g of geos) g.dispose();
      steel.dispose();
      dark.dispose();
      stripe.dispose();
      lamp.dispose();
    },
  };
}

/**
 * P6-022: the way on at the dock's lip: the apron's gully with its grate dragged aside, the culvert's cold light coming up out of it,
 * a wash of that light on the wet concrete round it (a quad, no lamp: one mesh more, no light in the facility's bake or shaders).
 */
export function buildGully(at: Vec3Tuple, yaw: number): Prop {
  const root = new THREE.Group();
  root.name = 'm44_gully';
  root.position.set(at[0], at[1], at[2]);
  root.rotation.y = yaw;
  const W = 0.84;
  const D = 0.5;
  const steel = new THREE.MeshStandardMaterial({ color: 0x6a7478, roughness: 0.5, metalness: 0.6 });
  const rust = new THREE.MeshStandardMaterial({ color: 0x75604e, roughness: 0.8, metalness: 0.3 });
  const glow = new THREE.MeshBasicMaterial({ color: 0x4e6c7c, toneMapped: false });
  const size = 128;
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x / (size - 1) - 0.5, y / (size - 1) - 0.5) * 2;
      const k = Math.max(0, 1 - d);
      const i = (y * size + x) * 4;
      px[i] = 150;
      px[i + 1] = 205;
      px[i + 2] = 235;
      px[i + 3] = Math.round(255 * k * k);
    }
  }
  const tex = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  const wash = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.34, toneMapped: false });
  const geos: THREE.BufferGeometry[] = [];
  const hole = new THREE.PlaneGeometry(W, D);
  hole.rotateX(-Math.PI / 2);
  geos.push(hole);
  const holeMesh = new THREE.Mesh(hole, glow);
  holeMesh.position.y = 0.006;
  root.add(holeMesh);
  const washGeo = new THREE.PlaneGeometry(3.6, 2.8);
  washGeo.rotateX(-Math.PI / 2);
  geos.push(washGeo);
  const washMesh = new THREE.Mesh(washGeo, wash);
  washMesh.position.y = 0.012;
  washMesh.renderOrder = 2;
  root.add(washMesh);
  const T = 0.05;
  boxes(root, [[[-W / 2 - T, 0, -D / 2 - T], [W / 2 + T, 0.024, -D / 2]], [[-W / 2 - T, 0, D / 2], [W / 2 + T, 0.024, D / 2 + T]], [[-W / 2 - T, 0, -D / 2], [-W / 2, 0.024, D / 2]], [[W / 2, 0, -D / 2], [W / 2 + T, 0.024, D / 2]]], steel, geos);
  // The dragged grate, tipped on the frame's long side, past the hole.
  const bars: Box[] = [];
  for (let i = 0; i <= 8; i++) bars.push([[-W / 2 + (i * W) / 8 - 0.008, 0, 0], [-W / 2 + (i * W) / 8 + 0.008, 0.016, D]]);
  bars.push([[-W / 2, 0, 0], [W / 2, 0.018, 0.022]], [[-W / 2, 0, D - 0.022], [W / 2, 0.018, D]]);
  const grate = new THREE.Group();
  grate.position.set(0.0, 0.02, D / 2 + T);
  grate.rotation.x = -0.26;
  boxes(grate, bars, rust, geos);
  root.add(grate);
  return {
    object: root,
    dispose(): void {
      root.removeFromParent();
      for (const g of geos) g.dispose();
      tex.dispose();
      steel.dispose();
      rust.dispose();
      glow.dispose();
      wash.dispose();
    },
  };
}
