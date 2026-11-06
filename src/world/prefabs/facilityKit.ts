import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Vec3Tuple } from '../../core/events';
import { FACILITY, beltLength, beltSpeed, type BeltSpec } from '../../systems/facility';
import { lineBinding, LINE_STYLES, type GnawBindingView, type LineStyle } from '../gnawBinding';
import { mergeStaticMeshes } from './mergeStatic';
import type { SurfaceKit } from './geom';

/**
 * P6-018: the Kujo facility's machines as prefabs, in world meters, not tied to any room (the test room `facility_lab` and part 2
 * of the region both place them). Each returns what it draws; `FacilitySet` runs them.
 *   buildCableBundle  three sheathed wires along the foot of a wall between two junction boxes, with the master switch box over them
 *   buildValveWheel   a red wheel on a wall pipe, low enough for a rat's forepaws
 *   buildConveyor     a rubber belt on a steel frame, end rollers, side lips, a strip curtain near its far end
 */

const HALF_PI = Math.PI / 2;
type Parts = { root: THREE.Object3D; geos: THREE.BufferGeometry[] };

const mesh = (p: Parts, geo: THREE.BufferGeometry, mat: THREE.Material, at: Vec3Tuple, cast = true): THREE.Mesh => {
  p.geos.push(geo);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(at[0], at[1], at[2]);
  m.castShadow = cast;
  m.receiveShadow = true;
  p.root.add(m);
  return m;
};

/** A wall run: a foot point on the floor against the wall, the wall's way (unit, x, z) and its outward normal (unit, x, z). */
export interface WallRun {
  at: Vec3Tuple;
  along: [number, number];
  out: [number, number];
}

const wallPoint = (w: WallRun, a: number, y: number, o: number): Vec3Tuple => [w.at[0] + w.along[0] * a + w.out[0] * o, w.at[1] + y, w.at[2] + w.along[1] * a + w.out[1] * o];
const wallYaw = (w: WallRun): number => Math.atan2(w.out[0], w.out[1]);

export const BUNDLE = {
  /** The run's half length (m), the wires' heights over the floor and how far out from the wall each one lies. */
  half: 0.3,
  wires: [
    { id: 'red', color: 0x8c2c24, at: 0.42, y: 0.05, out: 0.055 },
    { id: 'yellow', color: 0xa8902c, at: 0.5, y: 0.046, out: 0.075 },
    { id: 'blue', color: 0x2c4c78, at: 0.58, y: 0.05, out: 0.095 },
  ],
  radius: 0.0052,
  /** The junction boxes (half along, half height, how far out). */
  box: { half: 0.05, h: 0.1, out: 0.13 },
  /** The switch box on the wall: its middle's height, half sizes. */
  sw: { y: 0.55, hw: 0.11, hh: 0.16, d: 0.07 },
} as const;

export interface CableBundleView {
  /** Bite points (world), by wire. */
  wires: Array<{ key: string; bite: Vec3Tuple; view: GnawBindingView }>;
  /** Where a rat stands to bite (world). */
  stand: Vec3Tuple;
  /** The switch's lamp: red, or green once the cages are open. */
  setOpen(open: boolean): void;
  step(dt: number): void;
  dispose(): void;
}

export function buildCableBundle(root: THREE.Object3D, kit: SurfaceKit, colliders: ColliderDesc[], w: WallRun): CableBundleView {
  const B = BUNDLE;
  const p: Parts = { root, geos: [] };
  const yaw = wallYaw(w);
  const steel = kit.surface({ color: 0x6c7276, roughness: 0.5, metalness: 0.55 });
  const dark = kit.surface({ color: 0x3a3f44, roughness: 0.6, metalness: 0.4 });
  const yellowPaint = kit.surface({ color: 0xb09030, roughness: 0.7 });
  const lamp = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a0a08, emissive: 0xff2010, emissiveIntensity: 2.4, roughness: 0.4 }));
  const wires: CableBundleView['wires'] = [];
  const styled = (color: number): LineStyle => ({ ...LINE_STYLES.wire, radius: B.radius, color });
  for (const def of B.wires) {
    const a = wallPoint(w, -B.half, def.y, def.out);
    const b = wallPoint(w, B.half, def.y, def.out);
    const view = lineBinding(a, b, styled(def.color), def.at);
    root.add(view.object);
    wires.push({ key: def.id, bite: [a[0] + (b[0] - a[0]) * def.at, a[1], a[2] + (b[2] - a[2]) * def.at], view });
  }
  // The two junction boxes the wires run between, against the wall, with a lid strip and a collar for each wire.
  for (const side of [-1, 1]) {
    const c = wallPoint(w, side * (B.half + B.box.half), B.box.h / 2, B.box.out / 2);
    const g = new THREE.BoxGeometry(B.box.half * 2, B.box.h, B.box.out);
    const m = mesh(p, g, steel, c);
    m.rotation.y = yaw;
    const lid = mesh(p, new THREE.BoxGeometry(B.box.half * 2 + 0.008, 0.008, B.box.out + 0.008), dark, [c[0], c[1] + B.box.h / 2 + 0.004, c[2]]);
    lid.rotation.y = yaw;
    const hw = Math.abs(w.along[0]) * B.box.half + Math.abs(w.out[0]) * (B.box.out / 2);
    const hz = Math.abs(w.along[1]) * B.box.half + Math.abs(w.out[1]) * (B.box.out / 2);
    colliders.push(boxFromBounds([c[0] - hw, w.at[1], c[2] - hz], [c[0] + hw, w.at[1] + B.box.h, c[2] + hz], { tag: 'cable_box', surface: 'metal' }));
    for (const def of B.wires) {
      const gl = mesh(p, new THREE.CylinderGeometry(0.0095, 0.0095, 0.012, 10), dark, wallPoint(w, side * (B.half - 0.004), def.y, def.out));
      gl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(w.along[0], 0, w.along[1]));
    }
  }
  // The master switch box on the wall above, a conduit down to the left junction box, a lever and the lamp.
  const S = B.sw;
  const sw = wallPoint(w, 0, S.y, S.d / 2);
  mesh(p, new THREE.BoxGeometry(S.hw * 2, S.hh * 2, S.d), steel, sw).rotation.y = yaw;
  mesh(p, new THREE.BoxGeometry(S.hw * 1.6, 0.012, 0.012), yellowPaint, wallPoint(w, 0, S.y + S.hh * 0.72, S.d + 0.004), false).rotation.y = yaw;
  const lever = mesh(p, new THREE.BoxGeometry(0.018, 0.1, 0.018), dark, wallPoint(w, -0.03, S.y - 0.02, S.d + 0.02));
  lever.rotation.set(0.35, yaw, 0, 'YXZ');
  const bead = mesh(p, new THREE.SphereGeometry(0.014, 12, 8), lamp, wallPoint(w, 0.055, S.y + 0.03, S.d + 0.002), false);
  bead.name = 'master_switch_lamp';
  mesh(p, new THREE.CylinderGeometry(0.011, 0.011, S.y - S.hh - B.box.h, 10), dark, wallPoint(w, -B.half - B.box.half, (S.y - S.hh + B.box.h) / 2, 0.02));
  const across = mesh(p, new THREE.CylinderGeometry(0.011, 0.011, B.half + B.box.half, 10), dark, wallPoint(w, -(B.half + B.box.half) / 2, S.y - S.hh, 0.02));
  across.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(w.along[0], 0, w.along[1]));
  const stand = wallPoint(w, 0, 0, 0.235);
  return {
    wires,
    stand,
    setOpen(open) {
      lamp.color.setHex(open ? 0x0a3a14 : 0x3a0a08);
      lamp.emissive.setHex(open ? 0x20ff60 : 0xff2010);
      lever.rotation.x = open ? -0.35 : 0.35;
    },
    step(dt) {
      for (const x of wires) x.view.step(dt);
    },
    dispose() {
      for (const x of wires) x.view.dispose();
      for (const g of p.geos) g.dispose();
    },
  };
}

export const WHEEL = { r: 0.1, y: 0.19, out: 0.11, reach: 0.42, standOut: 0.34 } as const;

export interface ValveWheelView {
  /** The hub (world), the unit from the hub toward the wall's room side, the prompt point and where a rat stands. */
  hub: Vec3Tuple;
  normal: [number, number];
  prompt: Vec3Tuple;
  stand: Vec3Tuple;
  /** Turns the wheel to `k` of the whole hold. */
  turn(k: number): void;
  dispose(): void;
}

export function buildValveWheel(root: THREE.Object3D, kit: SurfaceKit, colliders: ColliderDesc[], at: Vec3Tuple, out: [number, number], id: string): ValveWheelView {
  const W = WHEEL;
  const yaw = Math.atan2(out[0], out[1]);
  const hub: Vec3Tuple = [at[0] + out[0] * W.out, at[1] + W.y, at[2] + out[1] * W.out];
  const group = new THREE.Group();
  group.name = `${id}_wheel`;
  group.position.set(hub[0], hub[1], hub[2]);
  group.rotation.y = yaw;
  root.add(group);
  const spin = new THREE.Group();
  group.add(spin);
  const enamel = kit.surface({ color: 0x9c362a, roughness: 0.55, metalness: 0.25 });
  const iron = kit.surface({ color: 0x5a5e62, roughness: 0.5, metalness: 0.6 });
  const geos: THREE.BufferGeometry[] = [];
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, pos: Vec3Tuple): THREE.Mesh => {
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  add(spin, new THREE.TorusGeometry(W.r, 0.011, 8, 28), enamel, [0, 0, 0]);
  for (let j = 0; j < 4; j++) add(spin, new THREE.BoxGeometry(0.009, W.r * 2, 0.009), enamel, [0, 0, 0]).rotation.z = (j * Math.PI) / 4;
  add(spin, new THREE.CylinderGeometry(0.02, 0.02, 0.03, 12), iron, [0, 0, 0]).rotation.x = HALF_PI;
  // The stem back to the wall and the pipe up it.
  add(group, new THREE.CylinderGeometry(0.014, 0.014, W.out, 10), iron, [0, 0, -W.out / 2]).rotation.x = HALF_PI;
  add(group, new THREE.CylinderGeometry(0.032, 0.032, 2.0, 12), iron, [0, 1.0 - W.y + 0.0, -W.out + 0.032]);
  add(group, new THREE.CylinderGeometry(0.045, 0.045, 0.016, 12), iron, [0, 0.11, -W.out + 0.032]);
  colliders.push({ shape: 'cylinder', pos: [at[0] + out[0] * 0.032, at[1] + 1.0, at[2] + out[1] * 0.032], halfHeight: 1.0, radius: 0.034, tag: `${id}_pipe`, surface: 'metal' });
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  colliders.push({ shape: 'box', pos: [hub[0], hub[1], hub[2]], half: [W.r + 0.012, W.r + 0.012, 0.016], rot: [q.x, q.y, q.z, q.w], tag: `${id}_wheel`, surface: 'metal' });
  return {
    hub,
    normal: [out[0], out[1]],
    prompt: [at[0] + out[0] * (W.out + 0.05), at[1] + 0.1, at[2] + out[1] * (W.out + 0.05)],
    stand: [at[0] + out[0] * W.standOut, at[1], at[2] + out[1] * W.standOut],
    turn(k) {
      spin.rotation.z = -k * FACILITY.valve.turns * Math.PI * 2;
    },
    dispose() {
      for (const g of geos) g.dispose();
    },
  };
}

export const BELT_DRAW = {
  /** The frame's height under the top (the rails stand this far over it), rollers' radius, legs every so far (m). */
  lip: 0.022,
  railW: 0.03,
  roller: 0.05,
  legEvery: 1.2,
  /** The curtain: strips' width, gap, the bar's height over the belt, how far they swing out of a rat's way. */
  strip: { w: 0.075, gap: 0.006, bar: 0.5, swing: 0.9, reach: 0.17 },
} as const;

export interface ConveyorView {
  /** Per frame: scrolls the rubber by the belt's run and turns the rollers (sim seconds); the strips part for `rat`. */
  update(simTime: number, rat: Vec3Tuple | null, dt: number): void;
  /** Debug: the rubber's offset now (m along the belt). */
  offset(): number;
  dispose(): void;
}

/**
 * A belt from `spec.a` to `spec.b`: solid from the floor to its top, so a rat stands on it and the runtime's carry moves him. The
 * rubber's UVs scroll (never `Texture.offset`: textures are shared). `curtain` puts the strip curtain that far along (m);
 * `curtainBar` is its bar's height over the belt and `curtainHalf` its half width, for a curtain that fills a wall's hatch (P6-020).
 */
export function buildConveyor(root: THREE.Object3D, kit: SurfaceKit, colliders: ColliderDesc[], spec: BeltSpec, floorY: number, o: { curtain?: number; rubber?: THREE.Material; curtainBar?: number; curtainHalf?: number } = {}): ConveyorView {
  const D = BELT_DRAW;
  const L = beltLength(spec);
  const dx = (spec.b[0] - spec.a[0]) / L;
  const dz = (spec.b[1] - spec.a[1]) / L;
  const cx = (spec.a[0] + spec.b[0]) / 2;
  const cz = (spec.a[1] + spec.b[1]) / 2;
  const yaw = Math.atan2(-dz, dx);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const group = new THREE.Group();
  group.name = `belt_${spec.id}`;
  group.position.set(cx, floorY, cz);
  group.rotation.y = yaw;
  root.add(group);
  const p: Parts = { root: group, geos: [] };
  const H = spec.top - floorY;
  const W = spec.halfWidth;
  const frame = kit.surface({ color: 0x4a5258, roughness: 0.5, metalness: 0.55 });
  const dark = kit.surface({ color: 0x2c3034, roughness: 0.6, metalness: 0.4 });
  const roller = kit.surface({ color: 0x80868a, roughness: 0.35, metalness: 0.75 });
  const rubber = o.rubber ?? kit.surface({ texture: 'tex_conveyor_belt_rubber', wet: false });
  // In the belt's own frame +x runs a to b and +z across it. The solid bed; the rubber lies on it.
  mesh(p, new THREE.BoxGeometry(L, H - 0.004, 2 * W), dark, [0, (H - 0.004) / 2, 0]);
  const topG = new THREE.PlaneGeometry(L, 2 * W);
  topG.rotateX(-HALF_PI);
  const uv = topG.getAttribute('uv') as THREE.BufferAttribute;
  const uv0 = Float32Array.from(uv.array as Float32Array);
  const tile = (rubber.userData['tileMeters'] as number | undefined) ?? 1;
  const top = mesh(p, topG, rubber, [0, H, 0], false);
  top.name = `belt_${spec.id}_rubber`;
  // Side rails: a low steel lip each side with bolts, on legs to the floor.
  for (const s of [-1, 1]) {
    mesh(p, new THREE.BoxGeometry(L + 0.04, H + D.lip, D.railW), frame, [0, (H + D.lip) / 2, s * (W + D.railW / 2)]);
    for (let u = -L / 2 + 0.2; u < L / 2; u += 0.4) {
      const b = mesh(p, new THREE.CylinderGeometry(0.007, 0.007, 0.006, 6), roller, [u, H * 0.55, s * (W + D.railW + 0.002)], false);
      b.rotation.x = HALF_PI;
    }
  }
  const rollers: THREE.Mesh[] = [];
  const rollG = new THREE.CylinderGeometry(D.roller, D.roller, 2 * W + 0.02, 14);
  p.geos.push(rollG);
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(rollG, roller);
    m.position.set((s * L) / 2, H - D.roller, 0);
    m.rotation.x = HALF_PI;
    m.castShadow = true;
    group.add(m);
    rollers.push(m);
  }
  // The solid bed as one box collider, the rails as thin ones (a rat stays on the strip unless he hops the lip).
  const rotArr: [number, number, number, number] = [q.x, q.y, q.z, q.w];
  colliders.push({ shape: 'box', pos: [cx, floorY + H / 2, cz], half: [L / 2, H / 2, W], rot: rotArr, tag: `belt_${spec.id}`, surface: 'cloth' });
  for (const s of [-1, 1]) {
    const ox = -dz * s * (W + D.railW / 2);
    const oz = dx * s * (W + D.railW / 2);
    colliders.push({ shape: 'box', pos: [cx + ox, floorY + (H + D.lip) / 2, cz + oz], half: [L / 2 + 0.02, (H + D.lip) / 2, D.railW / 2], rot: rotArr, tag: `belt_${spec.id}_rail`, surface: 'metal' });
  }
  // The strip curtain over the belt: a bar on two posts, clear PVC strips hanging to a hand over the rubber.
  const strips: Array<{ pivot: THREE.Group; z: number }> = [];
  let stripX = 0;
  let curtainDrop: number = D.strip.bar;
  if (o.curtain !== undefined) {
    const S = D.strip;
    stripX = o.curtain - L / 2;
    curtainDrop = o.curtainBar ?? S.bar;
    const half = o.curtainHalf ?? W;
    const fills = o.curtainHalf !== undefined;
    const barY = H + curtainDrop;
    const bar = mesh(p, new THREE.BoxGeometry(0.04, 0.04, fills ? 2 * half : 2 * W + 0.2), frame, [stripX, barY, 0]);
    bar.name = 'strip_bar';
    for (const s of [-1, 1]) mesh(p, new THREE.BoxGeometry(0.04, barY, 0.04), frame, [stripX, barY / 2, s * (fills ? half - 0.02 : W + 0.1)]);
    const pvc = kit.track(new THREE.MeshStandardMaterial({ color: 0x7f979c, roughness: 0.3, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }));
    pvc.userData['noOccluderDither'] = true;
    const n = Math.floor((2 * half) / (S.w + S.gap));
    const stripG = new THREE.BoxGeometry(0.003, curtainDrop - 0.015, S.w);
    stripG.translate(0, -(curtainDrop - 0.015) / 2, 0);
    p.geos.push(stripG);
    for (let i = 0; i < n; i++) {
      const pivot = new THREE.Group();
      const z = -half + (S.w + S.gap) * (i + 0.5);
      pivot.position.set(stripX, barY - 0.02, z);
      const m = new THREE.Mesh(stripG, pvc);
      m.castShadow = false;
      pivot.add(m);
      group.add(pivot);
      strips.push({ pivot, z });
    }
  }
  // P6-020: the bed, rails, bolts, bar and posts as one mesh a material (about 50 draws, twice with the shadow pass, were 45 of the
  // cage room's north aisle's budget). The rubber scrolls and the rollers turn: they stay their own. Not a bake target.
  const fixed = group.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh && c !== top && !rollers.includes(c as THREE.Mesh));
  const merged = mergeStaticMeshes(group, fixed, `belt_${spec.id}_frame`);
  p.geos.push(...merged.geos);
  for (const m of [...merged.meshes, ...fixed]) delete m.userData['bake'];
  const speed = beltSpeed(spec);
  let run = 0;
  return {
    update(simTime, rat, dt) {
      run = simTime * speed;
      const off = (run / tile) % 1;
      const a = uv.array as Float32Array;
      for (let i = 0; i < uv.count; i++) {
        a[i * 2] = ((uv0[i * 2] as number) * L) / tile - off;
        a[i * 2 + 1] = ((uv0[i * 2 + 1] as number) * 2 * W) / tile;
      }
      uv.needsUpdate = true;
      for (const r of rollers) r.rotation.y = -run / D.roller;
      if (strips.length === 0) return;
      // The rat in the belt's frame: strips within reach of him swing away, the way he goes; the rest ease back.
      let rx = 1e3;
      let rz = 0;
      if (rat && rat[1] < spec.top + Math.max(0.3, curtainDrop)) {
        const px = rat[0] - cx;
        const pz = rat[2] - cz;
        rx = px * dx + pz * dz - stripX;
        rz = -px * dz + pz * dx;
      }
      const S = D.strip;
      const k = 1 - Math.exp(-dt * 9);
      for (const s of strips) {
        const d = Math.hypot(rx, (s.z - rz) * 0.7);
        const want = d < S.reach ? S.swing * (1 - d / S.reach) : 0;
        s.pivot.rotation.z += (want - s.pivot.rotation.z) * k;
      }
    },
    offset: () => run,
    dispose() {
      for (const g of p.geos) g.dispose();
    },
  };
}
