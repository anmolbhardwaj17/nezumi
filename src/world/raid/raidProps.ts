import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RaidPot, RaidTrap, RaidVan } from '../../systems/raid';

/**
 * P6-011: the raid's two props, built in code: the Kujo trap bolted into the den's culvert and the Kujo van parked at the
 * arcade's east end with its rear doors open. Each is a few merged meshes with vertex colours (one draw per material kind), never
 * a bake target or occluder (they come and go with the raid, the bake does not see them), and casts shadows like any prop.
 */

/** Collects painted parts (boxes, cylinders) in one frame, then merges them into one geometry. */
class Painter {
  readonly parts: THREE.BufferGeometry[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  add(geo: THREE.BufferGeometry, hex: number, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.deleteAttribute('uv');
    this.q.setFromEuler(this.e.set(rot[0], rot[1], rot[2]));
    this.m.compose(new THREE.Vector3(...pos), this.q, new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(this.m);
    const c = new THREE.Color(hex);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.parts.push(g);
  }

  box(size: [number, number, number], hex: number, pos: [number, number, number], rot?: [number, number, number]): void {
    this.add(new THREE.BoxGeometry(...size), hex, pos, rot);
  }

  cyl(r: number, h: number, hex: number, pos: [number, number, number], rot?: [number, number, number], seg = 12): void {
    this.add(new THREE.CylinderGeometry(r, r, h, seg), hex, pos, rot);
  }

  mesh(name: string, mat: THREE.Material): THREE.Mesh {
    const geo = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    if (!geo) throw new Error(`${name}: merge failed`);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** P6-048: lathe parts too (the toppled stock pot). */
function lathe(p: Painter, pts: Array<[number, number]>, hex: number, pos: [number, number, number], rot: [number, number, number], seg = 22): void {
  p.add(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), hex, pos, rot);
}

const painted = (roughness: number, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });

/** Frees the group's meshes' geometries and materials (the raid's own; nothing is shared). */
export function disposeGroup(g: THREE.Object3D): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const x of mats) x.dispose();
  });
  g.removeFromParent();
}

const STEEL = 0xaab1b7;
const WIRE = 0x9097a0;
const PLATE = 0x737a80;
const BOLT = 0x4e5357;
const YELLOW = 0xd8b11e;
const BLACK = 0x18191a;
const KUJO_RED = 0xb3261e;

/**
 * The Kujo trap (den, the culvert at the trench's south end): a galvanized shutter plate bolted over the culvert's mouth with a
 * yellow and black band and the red Kujo tag, and in front of it a long wire box trap whose spring door is shut, its trigger
 * plate and bait cup inside, a clamp chained to the shutter. Fills the trap box of `RaidTrap` (its collider).
 */
export function buildRaidTrap(t: RaidTrap): THREE.Group {
  const g = new THREE.Group();
  g.name = 'raid_trap';
  const p = new Painter();
  const m = t.mouth;
  const zP = m.z - 0.006;
  // The shutter plate, its bolts, the band and the tag.
  p.box([m.w, m.h, 0.012], PLATE, [m.x, m.y + m.h / 2, zP]);
  for (const sx of [-1, 1]) for (const fy of [0.08, 0.5, 0.92]) p.cyl(0.009, 0.012, BOLT, [m.x + sx * (m.w / 2 - 0.035), m.y + m.h * fy, zP - 0.008], [Math.PI / 2, 0, 0], 8);
  const stripes = 9;
  const sw = m.w / stripes;
  for (let i = 0; i < stripes; i++) p.box([sw, 0.06, 0.004], i % 2 === 0 ? YELLOW : BLACK, [m.x - m.w / 2 + sw * (i + 0.5), m.y + m.h - 0.06, zP - 0.008]);
  p.box([0.16, 0.09, 0.004], KUJO_RED, [m.x + 0.18, m.y + 0.2, zP - 0.008]);
  p.box([0.12, 0.012, 0.005], 0xe9e4d8, [m.x + 0.18, m.y + 0.2, zP - 0.011]);
  // The box trap: a square tube frame, wire bars down both sides and over the top, the shut door at its open (north) end.
  const x0 = m.x - 0.29;
  const x1 = m.x + 0.29;
  const z0 = t.min[2] + 0.02;
  const z1 = zP - 0.012;
  const y0 = t.min[1];
  const y1 = Math.min(t.max[1], y0 + 0.3);
  const len = z1 - z0;
  const wid = x1 - x0;
  const tube = 0.012;
  for (const x of [x0, x1]) for (const y of [y0 + tube / 2, y1]) p.box([tube, tube, len], STEEL, [x, y, (z0 + z1) / 2]);
  for (const z of [z0, z1]) for (const y of [y0 + tube / 2, y1]) p.box([wid, tube, tube], STEEL, [(x0 + x1) / 2, y, z]);
  for (const x of [x0, x1]) for (const z of [z0, z1]) p.box([tube, y1 - y0, tube], STEEL, [x, (y0 + y1) / 2, z]);
  for (let z = z0 + 0.045; z < z1 - 0.02; z += 0.045) for (const x of [x0, x1]) p.box([0.004, y1 - y0, 0.004], WIRE, [x, (y0 + y1) / 2, z]);
  for (let z = z0 + 0.09; z < z1 - 0.02; z += 0.09) p.box([wid, 0.004, 0.004], WIRE, [(x0 + x1) / 2, y1, z]);
  for (let x = x0 + 0.06; x < x1 - 0.02; x += 0.06) p.box([0.004, 0.004, len], WIRE, [x, y1, (z0 + z1) / 2]);
  for (const fy of [0.35, 0.7]) for (const x of [x0, x1]) p.box([0.004, 0.004, len], WIRE, [x, y0 + (y1 - y0) * fy, (z0 + z1) / 2]);
  // The door: a barred plate shut over the north end, its spring coil and the latch rod along the top.
  // The door is a barred grid (the cage's inside shows through it): a frame, upright bars and two cross bars.
  for (const y of [y0 + 0.02, y1 - 0.02]) p.box([wid - 0.02, 0.01, 0.008], STEEL, [(x0 + x1) / 2, y, z0 - 0.008]);
  for (let x = x0 + 0.04; x < x1 - 0.02; x += 0.04) p.box([0.005, y1 - y0 - 0.03, 0.005], WIRE, [x, (y0 + y1) / 2, z0 - 0.008]);
  for (const fy of [0.4, 0.75]) p.box([wid - 0.02, 0.005, 0.005], WIRE, [(x0 + x1) / 2, y0 + (y1 - y0) * fy, z0 - 0.01]);
  for (let k = 0; k < 6; k++) p.add(new THREE.TorusGeometry(0.014, 0.0025, 5, 12), STEEL, [(x0 + x1) / 2 - 0.03 + k * 0.012, y1 + 0.012, z0 + 0.03], [0, Math.PI / 2, 0]);
  p.box([0.005, 0.005, len * 0.8], STEEL, [(x0 + x1) / 2 + 0.07, y1 + 0.008, (z0 + z1) / 2]);
  // Inside: the trigger plate on the floor and the bait cup.
  p.box([0.16, 0.006, 0.2], PLATE, [(x0 + x1) / 2, y0 + 0.006, z0 + len * 0.62]);
  p.cyl(0.03, 0.025, KUJO_RED, [(x0 + x1) / 2, y0 + 0.022, z0 + len * 0.8], undefined, 12);
  // A clamp bolted to the plate and its chain down to the frame.
  p.box([0.05, 0.08, 0.03], BOLT, [x1 + 0.02, y0 + 0.17, zP - 0.02]);
  for (let k = 0; k < 4; k++) p.add(new THREE.TorusGeometry(0.008, 0.002, 4, 8), STEEL, [x1 + 0.012, y0 + 0.13 - k * 0.022, zP - 0.04 - k * 0.004], [0, k % 2 ? Math.PI / 2 : 0, 0]);
  g.add(p.mesh('raid_trap_steel', painted(0.48, 0.55)));
  return g;
}

const VAN_WHITE = 0xe6e4de;
const VAN_GREY = 0x3a3d42;
const VAN_DARK = 0x1f2125;
const VAN_INNER = 0x52565c;
const RUBBER = 0x141518;
const HUB = 0x9aa0a6;
const GLASS = 0x12161c;
const TANK = 0xd6c548;
/** The van's rear axle (m from the rear bumper), the half length of a wheel arch and the arch's top. */
const REAR_AXLE = 0.75;
const ARCH = 0.37;
const ARCH_TOP = 0.64;

/**
 * The Kujo van (arcade, the east end): a white cab over van with the red Kujo stripe, parked with its rear doors swung open
 * toward the arcade, so its lit cargo bay shows: the yellow gas tanks, a coiled hose, crates of bait boxes, a step ladder. Its
 * collider is its body (`raidVanBox`). Local frame: +z forward (the nose), x to its left, the rear bumper's middle at 0.
 * Three meshes: the painted body (vertex colours), the glass (glossy), and the tail and marker lamps (emissive red).
 */
export function buildRaidVan(v: RaidVan): THREE.Group {
  const g = new THREE.Group();
  g.name = 'raid_van';
  g.position.set(...v.rear);
  g.rotation.y = v.yaw;
  const L = v.length;
  const W = v.width;
  const H = v.height;
  const hw = W / 2;
  const floor = 0.5;
  const bay = L - 1.35;
  const p = new Painter();
  const glass = new Painter();
  const lamps = new Painter();
  const wall = 0.035;
  // The cargo bay: floor, roof, the two sides (white outside, a grey lining inside), the bulkhead behind the cab.
  p.box([W, 0.05, bay], VAN_WHITE, [0, floor - 0.025, bay / 2]);
  p.box([W - 2 * wall, 0.01, bay - 0.05], VAN_INNER, [0, floor + 0.005, bay / 2 + 0.02]);
  p.box([W, wall, bay], VAN_WHITE, [0, H - wall / 2, bay / 2]);
  for (const s of [1, -1]) {
    p.box([wall, H - floor, bay], VAN_WHITE, [s * (hw - wall / 2), (H + floor) / 2, bay / 2]);
    p.box([0.008, H - floor - 0.05, bay - 0.05], VAN_INNER, [s * (hw - wall - 0.004), (H + floor) / 2, bay / 2 + 0.02]);
    // The skirt under the bay down to the sills, cut round the rear wheel's arch (the wheel shows in it).
    for (const [a, b] of [[0, REAR_AXLE - ARCH], [REAR_AXLE + ARCH, bay]] as const) {
      p.box([wall, floor - 0.22, b - a], VAN_WHITE, [s * (hw - wall / 2), (floor + 0.22) / 2, (a + b) / 2]);
    }
    // The red stripe and a plain round Kujo plate on each side.
    p.box([0.006, 0.09, L - 0.1], KUJO_RED, [s * (hw + 0.003), 0.95, L / 2]);
    p.cyl(0.24, 0.006, KUJO_RED, [s * (hw + 0.004), 1.35, bay * 0.55], [0, 0, Math.PI / 2], 24);
    p.cyl(0.19, 0.007, VAN_WHITE, [s * (hw + 0.005), 1.35, bay * 0.55], [0, 0, Math.PI / 2], 24);
  }
  p.box([W - 2 * wall, H - floor, 0.04], VAN_INNER, [0, (H + floor) / 2, bay - 0.02]);
  // The cab: the lower body, the sloped screen frame, the roof over it, the bumper and the grille.
  const cz0 = bay;
  const cl = L - bay;
  // The lower cab, with the front wheel's arch cut out of it (the chassis dark between the wheels inside the arch).
  const front = L - 0.78;
  p.box([W, 1.05 - ARCH_TOP, cl], VAN_WHITE, [0, ARCH_TOP + (1.05 - ARCH_TOP) / 2, cz0 + cl / 2]);
  for (const [a, b] of [[cz0, front - ARCH], [front + ARCH, L]] as const) {
    p.box([W, ARCH_TOP - 0.22, b - a], VAN_WHITE, [0, 0.22 + (ARCH_TOP - 0.22) / 2, (a + b) / 2]);
  }
  p.box([W - 0.5, ARCH_TOP - 0.22, 2 * ARCH], VAN_DARK, [0, 0.22 + (ARCH_TOP - 0.22) / 2, front]);
  p.box([W, H - 1.05, cl * 0.42], VAN_WHITE, [0, (H + 1.05) / 2, cz0 + cl * 0.21]);
  for (const s of [1, -1]) p.box([0.06, H - 1.05, 0.06], VAN_WHITE, [s * (hw - 0.03), (H + 1.05) / 2 - 0.05, cz0 + cl * 0.42 + 0.15], [-0.45, 0, 0]);
  glass.box([W - 0.14, (H - 1.05) * 1.05, 0.012], GLASS, [0, (H + 1.05) / 2 - 0.05, cz0 + cl * 0.42 + 0.16], [-0.45, 0, 0]);
  for (const s of [1, -1]) glass.box([0.01, 0.46, 0.58], GLASS, [s * (hw + 0.003), 1.5, cz0 + cl * 0.3]);
  p.box([W + 0.04, 0.16, 0.12], VAN_GREY, [0, 0.36, L + 0.02]);
  for (let k = 0; k < 4; k++) p.box([0.86, 0.012, 0.01], VAN_GREY, [0, 0.58 + k * 0.026, L + 0.004]);
  p.box([0.33, 0.165, 0.012], 0xe8e4d4, [0, 0.36, L + 0.085]);
  for (const s of [1, -1]) {
    lamps.box([0.26, 0.12, 0.02], 0xfff0d6, [s * (hw - 0.2), 0.68, L + 0.002]);
    p.box([0.05, 0.16, 0.11], VAN_GREY, [s * (hw + 0.12), 1.45, cz0 + 0.25]);
  }
  // The rear: the bumper with its step, the tail lamps on the corner posts, the plate.
  p.box([W + 0.04, 0.16, 0.14], VAN_GREY, [0, 0.36, -0.03]);
  p.box([0.6, 0.03, 0.18], VAN_DARK, [0, 0.46, -0.08]);
  p.box([0.33, 0.165, 0.012], 0xe8e4d4, [0, 0.62, -0.065]);
  for (const s of [1, -1]) {
    p.box([0.06, H - floor, 0.06], VAN_WHITE, [s * (hw - 0.03), (H + floor) / 2, 0.03]);
    lamps.box([0.05, 0.26, 0.02], 0xff2a1a, [s * (hw - 0.03), 0.92, -0.008]);
  }
  p.box([W, 0.08, 0.06], VAN_WHITE, [0, H - 0.04, 0.03]);
  // The rear doors, swung open about 100 degrees to each side on their hinges at the corner posts, each with its window.
  const dw = hw - 0.02;
  const dh = H - floor - 0.12;
  const open = (110 * Math.PI) / 180;
  for (const s of [1, -1]) {
    // Closed a leaf runs from its hinge toward the middle (-s along x); opened by `open` its free end swings back and out.
    const hx = s * (hw + 0.01);
    const dx = -s * Math.cos(open);
    const dz = -Math.sin(open);
    const yaw = Math.atan2(-dz, dx);
    // The leaf's outer face normal (its local +z: out of the van when shut).
    const nx = Math.sin(yaw);
    const nz = Math.cos(yaw);
    const mx = hx + dx * (dw / 2);
    const mz = -0.02 + dz * (dw / 2);
    const my = floor + 0.06 + dh / 2;
    p.box([dw, dh, 0.035], VAN_WHITE, [mx, my, mz], [0, yaw, 0]);
    p.box([dw - 0.08, dh - 0.1, 0.006], VAN_INNER, [mx - nx * 0.02, my, mz - nz * 0.02], [0, yaw, 0]);
    glass.box([dw - 0.16, 0.42, 0.006], GLASS, [mx + nx * 0.02, floor + 0.06 + dh * 0.75, mz + nz * 0.02], [0, yaw, 0]);
    glass.box([dw - 0.16, 0.42, 0.006], GLASS, [mx - nx * 0.024, floor + 0.06 + dh * 0.75, mz - nz * 0.024], [0, yaw, 0]);
    for (const hy of [floor + 0.3, floor + dh - 0.1]) p.box([0.03, 0.06, 0.04], VAN_GREY, [hx, hy, -0.01]);
  }
  // The cargo: two gas tanks strapped to the left wall, a coiled hose, three crates of bait boxes, a folded step ladder.
  for (const k of [0, 1]) {
    p.cyl(0.17, 0.9, TANK, [hw - 0.26, floor + 0.47, 0.6 + k * 0.42], undefined, 16);
    p.cyl(0.05, 0.08, VAN_GREY, [hw - 0.26, floor + 0.96, 0.6 + k * 0.42], undefined, 10);
    p.box([0.36, 0.03, 0.02], VAN_DARK, [hw - 0.26, floor + 0.7, 0.6 + k * 0.42 - 0.17]);
  }
  for (let k = 0; k < 4; k++) p.add(new THREE.TorusGeometry(0.2 - k * 0.012, 0.018, 6, 20), 0x2c3a2c, [hw - 0.3, floor + 0.04 + k * 0.035, 1.55], [Math.PI / 2, 0, 0]);
  const crates: Array<[number, number, number]> = [
    [-0.42, floor + 0.15, 0.5],
    [-0.42, floor + 0.45, 0.5],
    [-0.4, floor + 0.15, 1.05],
  ];
  for (const c of crates) {
    p.box([0.5, 0.3, 0.42], 0x3c5a7a, c);
    for (let i = 0; i < 3; i++) p.box([0.12, 0.07, 0.1], 0x2a2a28, [c[0] - 0.14 + i * 0.14, c[1] + 0.185, c[2]]);
  }
  p.box([0.42, 0.05, 1.3], 0x9aa0a6, [-0.05, H - 0.2, bay * 0.55]);
  // Wheels in their arches (the tyre's face just inside the body line), a dark arch lip over each.
  for (const z of [REAR_AXLE, L - 0.78]) {
    for (const s of [1, -1]) {
      p.cyl(0.3, 0.2, RUBBER, [s * (hw - 0.12), 0.3, z], [0, 0, Math.PI / 2], 18);
      p.cyl(0.17, 0.21, HUB, [s * (hw - 0.115), 0.3, z], [0, 0, Math.PI / 2], 12);
      p.box([0.03, 0.05, 2 * ARCH + 0.04], VAN_GREY, [s * (hw + 0.003), (z === REAR_AXLE ? floor : ARCH_TOP) + 0.02, z]);
    }
  }
  g.add(p.mesh('raid_van_body', painted(0.45, 0.08)));
  const gm = glass.mesh('raid_van_glass', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.6 }));
  gm.castShadow = false;
  g.add(gm);
  const lm = lamps.mesh('raid_van_lamps', new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.4 }));
  lm.castShadow = false;
  // Emissive in the lamps' own colours (white heads, red tails).
  (lm.material as THREE.MeshStandardMaterial).onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;');
  };
  g.add(lm);
  return g;
}

/** The van's collider box (world, axis aligned: the van is parked along x or z). */
export function raidVanBox(v: RaidVan): { min: [number, number, number]; max: [number, number, number] } {
  const fx = Math.sin(v.yaw);
  const fz = Math.cos(v.yaw);
  const ax = Math.abs(fx) > 0.5;
  const front: [number, number] = [v.rear[0] + fx * v.length, v.rear[2] + fz * v.length];
  const hw = v.width / 2;
  const xs = ax ? [v.rear[0], front[0]] : [v.rear[0] - hw, v.rear[0] + hw];
  const zs = ax ? [v.rear[2] - hw, v.rear[2] + hw] : [v.rear[2], front[1]];
  return { min: [Math.min(...(xs as [number, number])), v.rear[1], Math.min(...(zs as [number, number]))], max: [Math.max(...(xs as [number, number])), v.rear[1] + v.height, Math.max(...(zs as [number, number]))] };
}

/** P6-048: the toppled stock pot's size (the kitchen's own pot, `ramen_kitchen/props.ts` stockPot): radius, height, rim. */
export const POT = { r: 0.18, h: 0.34, rim: 0.186 } as const;

/** The pot's turn: its mouth (local -x) along the spec's `mouth` direction. */
export const potYaw = (pot: RaidPot): number => Math.atan2(pot.mouth[1], -pot.mouth[0]);

/**
 * P6-048: the kitchen's stock pot knocked off the range by the search: the same stainless pot lying on its side on the tiles,
 * its mouth toward the spill (`decal_spilled_stock_pot`), the lid dropped flat beside it. One
 * painted mesh (vertex colours), like the trap and the van. Local frame: the pot's axis along x, the mouth at -x.
 */
export function buildRaidPot(pot: RaidPot): THREE.Group {
  const g = new THREE.Group();
  g.name = 'raid_pot';
  g.position.set(pot.x, 0, pot.z);
  g.rotation.y = potYaw(pot);
  const p = new Painter();
  const { r, h, rim } = POT;
  // The lathe's +y (base to mouth) turned to -x, its side resting on the floor (the rim is the widest: it touches first).
  const side: [number, number, number] = [0, 0, Math.PI / 2];
  const at: [number, number, number] = [h / 2, rim, 0];
  lathe(p, [[0.001, 0], [r - 0.01, 0], [r, 0.012], [r, h - 0.02], [rim, h - 0.008], [rim, h]], 0xa8aeb6, at, side);
  lathe(p, [[r, h], [r - 0.008, h - 0.01], [r - 0.008, 0.014], [0.001, 0.012]], 0x9aa0a8, at, side);
  // A film of broth left inside along the low side (narrow: it stays inside the curved wall).
  p.box([h - 0.04, 0.003, 0.05], 0xc79a52, [0, 0.0165, 0]);
  // The ear handles (out to either side, clear of the floor) and the band round the body.
  for (const s of [-1, 1]) p.add(new THREE.TorusGeometry(0.03, 0.007, 5, 12), 0xb0b4bc, [h / 2 - 0.27, rim, s * (r + 0.018)], [Math.PI / 2, 0, 0]);
  p.add(new THREE.TorusGeometry(r + 0.001, 0.005, 4, 24), 0x9a9fa7, [h / 2 - 0.2, rim, 0], [0, Math.PI / 2, 0]);
  // The lid, knocked off and lying flat on the tiles beside the pot, its knob up.
  lathe(p, [[0.19, 0.0], [0.188, 0.004], [0.15, 0.01], [0.04, 0.019], [0.001, 0.022]], 0xb4b8c0, [0.1, 0.0, 0.43], [0, 0, 0]);
  p.cyl(0.014, 0.016, 0x2a2a2e, [0.1, 0.028, 0.43], undefined, 8);
  // Double sided: the lathe's base disc and lip face one way only (seen from outside the base read as a hole). Brighter and
  // less metallic than the range's steel: a pot lying in the dark reflected only black and read as a black ball.
  const mat = painted(0.38, 0.22);
  mat.side = THREE.DoubleSide;
  const mesh = p.mesh('raid_pot_steel', mat);
  g.add(mesh);
  return g;
}

/** The toppled pot's collider box (world, axis aligned round the turned body; the lid and ladle are flat on the floor). */
export function raidPotBox(pot: RaidPot): { min: [number, number, number]; max: [number, number, number] } {
  const yaw = potYaw(pot);
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  const ax = POT.h / 2;
  const ar = POT.rim;
  const hx = c * ax + s * ar;
  const hz = s * ax + c * ar;
  return { min: [pot.x - hx, 0, pot.z - hz], max: [pot.x + hx, 2 * POT.rim, pot.z + hz] };
}
