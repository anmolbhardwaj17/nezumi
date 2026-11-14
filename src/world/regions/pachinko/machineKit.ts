import * as THREE from 'three';
import { PartBuilder, type V3 } from '../../prefabs/parts';

/**
 * P7-236: one pachinko machine, built once in its own frame and instanced 64 times (`MachineSet` in index.ts). The frame:
 * x along the row (the viewer's right), y up from the hall floor, z out of the row's face (z 0 is the counter's face).
 * The machine's slot is the row's 0.54 m pitch: the body (a bevelled frame round an arched window, a crown on top, the
 * lower panel with the trays and the firing handle) takes the left 0.47 m, the ball lending card unit the right 6 cm, so
 * every machine has its card unit beside it and the row ends stay clean.
 *
 * Two levels: `near` (every part, at most 1,500 triangles with the lamps and quads) and `far` (the frame, the crown and
 * the lower panel only, for rows across the hall). Surfaces: `plastic` (vertex colours near white on the frame, so the
 * instance colour paints it the machine's frame colour; dark parts stay dark) and `metal` (the chrome).
 */
export const MK = {
  /** The body's centre x in the slot and its half width. */
  bx: -0.033,
  hw: 0.234,
  /** The body from over the ledge (a dark plinth under it stands on the ledge) to the top rail, the lower panel's top, how far the upper frame stands out. */
  y0: 0.76,
  y1: 1.5,
  lowTop: 0.975,
  depth: 0.055,
  lowDepth: 0.05,
  /** The window (and the playfield behind it): half width, bottom, where the arch springs, the arch's top. */
  win: { hw: 0.18, y0: 0.995, spring: 1.3, top: 1.445 },
  /** The playfield's depth (3 cm behind the glass) and the glass. */
  fieldZ: 0.022,
  glassZ: 0.05,
  /** The crown: an arch over the top rail. */
  crown: { hw: 0.2, rise: 0.07, z0: 0.005, z1: 0.05 },
  /** The card unit column (right of the body), its face display. */
  card: { x: 0.234, hw: 0.027, y0: 0.76, y1: 1.32, d: 0.05, face: { y0: 1.12, y1: 1.24 } },
  /** The trays (centre y, z, half length along x, radius) and the handle. */
  upperTray: { x: -0.058, y: 0.95, z: 0.08, hl: 0.145, r: 0.03 },
  // Over the ledge's ball box (0.805 m) and the ball cups (0.82 m) where they stand under it.
  lowerTray: { x: -0.083, y: 0.835, z: 0.072, hl: 0.1, r: 0.022 },
  handle: { x: 0.142, y: 0.862 },
  /** The lower panel's badge (the board's emblem). */
  badge: { x: -0.063, y: 0.872, w: 0.105, h: 0.06 },
} as const;

/** The window outline (counter clockwise, body centred x, hall y), grown by `grow`: an arched top over straight sides. */
export function windowOutline(seg: number, grow = 0): Array<[number, number]> {
  const W = MK.win;
  const hw = W.hw + grow;
  const out: Array<[number, number]> = [
    [MK.bx - hw, W.y0 - grow],
    [MK.bx + hw, W.y0 - grow],
  ];
  const rise = W.top - W.spring + grow;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    out.push([MK.bx + Math.cos(a) * hw, W.spring + Math.sin(a) * rise]);
  }
  return out;
}

const shapeOf = (pts: ReadonlyArray<[number, number]>): THREE.Shape => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
const pathOf = (pts: ReadonlyArray<[number, number]>): THREE.Path => new THREE.Path(pts.map(([x, y]) => new THREE.Vector2(x, y)));

/** The upper frame: the body's outline from the lower panel to the top rail with the arched window cut out. */
function upperFrame(bevel: boolean, seg: number): THREE.BufferGeometry {
  const x0 = MK.bx - MK.hw;
  const x1 = MK.bx + MK.hw;
  const shape = shapeOf([
    [x0, MK.lowTop],
    [x1, MK.lowTop],
    [x1, MK.y1],
    [x0, MK.y1],
  ]);
  shape.holes.push(pathOf([...windowOutline(seg)].reverse()));
  const b = 0.006;
  const geo = bevel
    ? new THREE.ExtrudeGeometry(shape, { depth: MK.depth - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: 1 })
    : new THREE.ExtrudeGeometry(shape, { depth: MK.depth, bevelEnabled: false, curveSegments: 1 });
  if (bevel) geo.translate(0, 0, b);
  return geo;
}

/** The chrome trim ring round the glass: the window outline grown by 1.2 cm with the window cut out, 6 mm thick. */
function trimRing(seg: number): THREE.BufferGeometry {
  const shape = shapeOf(windowOutline(seg, 0.012));
  shape.holes.push(pathOf([...windowOutline(seg, 0)].reverse()));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, MK.depth);
  return geo;
}

/** The crown over the top rail: a flat bottom, an arched top. */
function crown(seg: number): THREE.BufferGeometry {
  const C = MK.crown;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    pts.push([MK.bx + Math.cos(a) * C.hw, MK.y1 - 0.002 + Math.sin(a) * C.rise]);
  }
  const geo = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: C.z1 - C.z0, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, C.z0);
  return geo;
}

/**
 * A tray: a U shaped trough (a half round shell with a rim) running along x, `hl` either side of its centre, open on top.
 * The shell is extruded, so it has an inside and an outside.
 */
function trough(hl: number, r: number, seg: number, wall = 0.004): THREE.BufferGeometry {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= seg; i++) {
    const a = Math.PI + (i / seg) * Math.PI;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let i = seg; i >= 0; i--) {
    const a = Math.PI + (i / seg) * Math.PI;
    pts.push([Math.cos(a) * (r - wall), Math.sin(a) * (r - wall)]);
  }
  // Counter clockwise for three's shape: the outer arc runs left, down, right; the inner back.
  const geo = new THREE.ExtrudeGeometry(shapeOf(pts.reverse()), { depth: 2 * hl, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -hl);
  // Shape (a, b) with the extrusion along z: turn it so the extrusion runs along x and a runs along z.
  geo.rotateY(Math.PI / 2);
  return geo;
}

/** The parts of one machine at a level, in the machine's frame. */
export function machineParts(level: 'near' | 'far'): PartBuilder {
  const pb = new PartBuilder();
  const near = level === 'near';
  const FRAME = 0xf2f2f2;
  // The upper frame round the window (1 cm chamfer near), the crown, the lower panel (rounded top front edge).
  pb.add('plastic', FRAME, upperFrame(near, near ? 16 : 6));
  pb.add('plastic', FRAME, crown(near ? 8 : 4));
  const lowH = MK.lowTop - MK.y0;
  if (near) pb.bevelBox('plastic', 0xd6d6d6, [2 * MK.hw, lowH, MK.lowDepth], { axis: 'x', r: [0.004, 0.006, 0.018, 0.004], seg: 2 }, { at: [MK.bx, MK.y0 + lowH / 2, MK.lowDepth / 2] });
  else pb.box('plastic', 0xd6d6d6, [2 * MK.hw, lowH, MK.lowDepth], { at: [MK.bx, MK.y0 + lowH / 2, MK.lowDepth / 2] });
  // A dark plinth under the lower panel, set back, standing on the ledge (the ledge's props stand in front of it).
  pb.box('plastic', 0x141418, [2 * MK.hw - 0.012, MK.y0 - 0.742, 0.03], { at: [MK.bx, (MK.y0 + 0.742) / 2, 0.015] });
  // The card unit: a dark column with a chamfered front, its bill slot lip.
  const C = MK.card;
  const ch = C.y1 - C.y0;
  if (near) pb.bevelBox('plastic', 0x34343c, [2 * C.hw, ch, C.d], { axis: 'y', r: [0.002, 0.002, 0.008, 0.008], seg: 1 }, { at: [C.x, C.y0 + ch / 2, C.d / 2] });
  else pb.box('plastic', 0x34343c, [2 * C.hw, ch, C.d], { at: [C.x, C.y0 + ch / 2, C.d / 2] });
  const U = MK.upperTray;
  const L = MK.lowerTray;
  const H = MK.handle;
  if (near) {
    pb.box('plastic', 0x1a1a1e, [2 * C.hw - 0.012, 0.012, 0.012], { at: [C.x, C.face.y0 - 0.06, C.d + 0.004] });
    pb.add('metal', 0xe8eaee, new THREE.BoxGeometry(2 * C.hw - 0.006, 0.004, 0.004), { at: [C.x, C.y1 - 0.004, C.d - 0.002] });
    // The chrome trim ring round the glass.
    pb.add('metal', 0xf4f4f6, trimRing(16));
    // Two speaker grilles in the top corners: a dark panel, three bright slats.
    for (const side of [-1, 1]) {
      const gx = MK.bx + side * 0.186;
      pb.box('plastic', 0x16161a, [0.068, 0.044, 0.004], { at: [gx, 1.455, MK.depth + 0.002] });
      for (let k = 0; k < 3; k++) pb.box('plastic', 0x6a6a72, [0.058, 0.005, 0.004], { at: [gx, 1.442 + k * 0.013, MK.depth + 0.005] });
    }
    // The upper ball tray: a chrome trough with a rolled front lip; the lower tray under it.
    pb.add('metal', 0xe4e6ea, trough(U.hl, U.r, 12), { at: [U.x, U.y, U.z] });
    pb.add('metal', 0xf0f2f4, new THREE.CylinderGeometry(0.004, 0.004, 2 * U.hl, 6), { at: [U.x, U.y, U.z + U.r], rot: [0, 0, Math.PI / 2] });
    pb.add('metal', 0xd8dade, trough(L.hl, L.r, 6), { at: [L.x, L.y, L.z] });
    pb.add('metal', 0xe8eaee, new THREE.CylinderGeometry(0.0035, 0.0035, 2 * L.hl, 6), { at: [L.x, L.y, L.z + L.r], rot: [0, 0, Math.PI / 2] });
    // The firing handle: a chrome base disc, a chrome ring, a black lathe knob pointing out of the panel.
    const hz = MK.lowDepth;
    pb.cyl('metal', 0xdcdee2, 0.03, 0.03, 0.006, { at: [H.x, H.y, hz + 0.003], rot: [Math.PI / 2, 0, 0] }, 12);
    pb.torus('metal', 0xf4f4f6, 0.026, 0.0032, { at: [H.x, H.y, hz + 0.01] }, 3, 12);
    pb.lathe(
      'plastic',
      0x1c1c20,
      [
        [0.02, 0.0],
        [0.024, 0.01],
        [0.024, 0.022],
        [0.019, 0.034],
        [0.01, 0.04],
        [0.0, 0.041],
      ],
      { at: [H.x, H.y, hz + 0.006], rot: [Math.PI / 2, 0, 0] },
      16,
    );
  } else {
    // Far: the trays and the handle as plain shapes.
    pb.box('metal', 0xd8dade, [2 * U.hl, 0.03, 2 * U.r], { at: [U.x, U.y - U.r / 2, U.z] });
    pb.box('metal', 0xd0d2d6, [2 * L.hl, 0.024, 2 * L.r], { at: [L.x, L.y - L.r / 2, L.z] });
    pb.cyl('plastic', 0x1c1c20, 0.024, 0.024, 0.04, { at: [H.x, H.y, MK.lowDepth + 0.02], rot: [Math.PI / 2, 0, 0] }, 8);
  }
  return pb;
}

/** Steel balls left in the upper tray (machine frame), a few, gathered toward the tray's low end. */
export function trayBalls(n: number, seed: number): V3[] {
  const U = MK.upperTray;
  const r = 0.0055;
  const out: V3[] = [];
  for (let k = 0; k < n; k++) {
    const row = k % 2;
    const along = Math.floor(k / 2);
    out.push([U.x + U.hl - 0.02 - along * 0.0115 - row * 0.006 - (seed % 3) * 0.01, U.y - U.r + 0.004 + r + row * 0.007, U.z + (row ? 0.008 : -0.004)]);
  }
  return out;
}

/** The crown's lamp bulbs (machine frame): five along the arch, just inside its edge. */
export function crownBulbs(): V3[] {
  const C = MK.crown;
  return [0.16, 0.33, 0.5, 0.67, 0.84].map((t): V3 => {
    const x = -C.hw + 2 * C.hw * t;
    const y = MK.y1 + C.rise * Math.sqrt(Math.max(0, 1 - (x / C.hw) ** 2)) - 0.024;
    return [MK.bx + x, y, C.z1 + 0.004];
  });
}

/** The machine's matrix in the hall: the slot centre `x`, the row's face `z`, facing out `out` (+1 north, -1 south). */
export function machineMatrix(x: number, faceZ: number, out: 1 | -1, m = new THREE.Matrix4()): THREE.Matrix4 {
  m.makeRotationY(out > 0 ? 0 : Math.PI);
  m.setPosition(x, 0, faceZ);
  return m;
}

/** A machine frame point in the hall. */
export function toHall(p: V3, x: number, faceZ: number, out: 1 | -1): V3 {
  return [x + out * p[0], p[1], faceZ + out * p[2]];
}

/** One placed machine: its slot centre, its row's face, which way it faces, its frame colour, how many balls it holds. */
export interface MachinePlace {
  x: number;
  faceZ: number;
  out: 1 | -1;
  color: number;
  balls: number;
}

/** Machines nearer than this (m, level) to the camera draw every part; past `far` they draw the far level. */
export const MACHINE_LOD = { near: 5.0, far: 5.6 } as const;

/**
 * P7-236: the 64 machines as instances: per surface one InstancedMesh for each level (near, far) and one for the tray
 * balls. `update(camera)` moves each machine between the levels by its distance to the camera (with a little hysteresis)
 * and rewrites the instance lists only when a machine changes level. Out of the bake (render only, like the batches'
 * props). Until the first camera update every machine draws near.
 */
export class MachineSet {
  readonly group = new THREE.Group();
  readonly meshes: { near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[]; balls: THREE.InstancedMesh };
  /** Triangles of one machine at each level (the kit only: no lamps, quads or balls). */
  readonly triangles: { near: number; far: number; ball: number };
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly isNear: boolean[];
  private readonly ballsOf: V3[][];
  private readonly mats: THREE.Matrix4[];
  private readonly tmp = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  changes = 0;

  constructor(
    readonly places: readonly MachinePlace[],
    material: (id: 'plastic' | 'metal') => THREE.Material,
    ballMaterial: THREE.Material,
  ) {
    this.group.name = 'pk_machines';
    this.isNear = places.map(() => true);
    this.mats = places.map((p) => machineMatrix(p.x, p.faceZ, p.out));
    this.ballsOf = places.map((p, i) => (p.balls > 0 ? trayBalls(p.balls, i) : []));
    const count = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    const tris = { near: 0, far: 0, ball: 0 };
    const levels = { near: [] as THREE.InstancedMesh[], far: [] as THREE.InstancedMesh[] };
    for (const level of ['near', 'far'] as const) {
      for (const [mat, geo] of machineParts(level).build()) {
        if (mat !== 'plastic' && mat !== 'metal') throw new Error(`machine kit surface ${mat}`);
        this.geos.push(geo);
        tris[level] += count(geo);
        const mesh = new THREE.InstancedMesh(geo, material(mat), places.length);
        mesh.name = `pk_machines_${level}_${mat}`;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.userData['reflectCard'] = false;
        // Not a bake occluder: the bake's layout hash reads an occluder's instance matrices, and the levels change them.
        places.forEach((p, i) => mesh.setColorAt(i, this.color.set(mat === 'plastic' ? p.color : 0xffffff)));
        levels[level].push(mesh);
        this.group.add(mesh);
      }
    }
    const ballGeo = new THREE.IcosahedronGeometry(0.0055, 0);
    this.geos.push(ballGeo);
    tris.ball = count(ballGeo);
    const ballCap = this.ballsOf.reduce((n, b) => n + b.length, 0);
    const balls = new THREE.InstancedMesh(ballGeo, ballMaterial, Math.max(1, ballCap));
    balls.name = 'pk_tray_balls';
    balls.castShadow = false;
    balls.receiveShadow = true;
    balls.userData['reflectCard'] = false;
    this.group.add(balls);
    this.meshes = { near: levels.near, far: levels.far, balls };
    this.triangles = tris;
    this.write();
  }

  /** Machines drawn near now. */
  get nearCount(): number {
    return this.isNear.filter(Boolean).length;
  }

  /** Moves machines between the levels by their distance to `camera` (horizontal); rewrites the lists on a change. */
  update(camera: THREE.Camera): void {
    const cx = camera.position.x;
    const cz = camera.position.z;
    let changed = false;
    this.places.forEach((p, i) => {
      const d = Math.hypot(p.x - cx, p.faceZ - cz);
      const was = this.isNear[i] as boolean;
      const now = was ? d < MACHINE_LOD.far : d < MACHINE_LOD.near;
      if (now !== was) {
        this.isNear[i] = now;
        changed = true;
      }
    });
    if (changed) {
      this.changes++;
      this.write();
    }
  }

  /** Every machine at one level (debug and tests). */
  force(level: 'near' | 'far'): void {
    this.isNear.fill(level === 'near');
    this.write();
  }

  private write(): void {
    let nb = 0;
    const counts = { near: 0, far: 0 };
    this.places.forEach((p, i) => {
      const level = this.isNear[i] ? 'near' : 'far';
      const k = counts[level]++;
      for (const mesh of this.meshes[level]) {
        mesh.setMatrixAt(k, this.mats[i] as THREE.Matrix4);
        mesh.setColorAt(k, this.color.set(mesh.name.endsWith('plastic') ? p.color : 0xffffff));
      }
      if (level !== 'near') return;
      for (const b of this.ballsOf[i] as V3[]) {
        this.tmp.makeTranslation(...toHall(b, p.x, p.faceZ, p.out));
        this.meshes.balls.setMatrixAt(nb++, this.tmp);
      }
    });
    for (const level of ['near', 'far'] as const)
      for (const mesh of this.meshes[level]) {
        mesh.count = counts[level];
        mesh.visible = counts[level] > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingBox();
        mesh.computeBoundingSphere();
      }
    this.meshes.balls.count = nb;
    this.meshes.balls.visible = nb > 0;
    this.meshes.balls.instanceMatrix.needsUpdate = true;
    this.meshes.balls.computeBoundingSphere();
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of [...this.meshes.near, ...this.meshes.far, this.meshes.balls]) m.dispose();
  }
}

/**
 * The glass's sheen (machine frame): two soft diagonal streaks across the window, as an additive vertex coloured film
 * (black edges add nothing, the bright middle line is the downlight's streak). A lit display behind a real pane hides any
 * reflection the pane could draw, so the sheen is drawn. `gain` scales the streaks' colour.
 */
export function glassStreaks(gain: number): THREE.BufferGeometry {
  const W = MK.win;
  const z = MK.glassZ;
  const pos: number[] = [];
  const col: number[] = [];
  const band = (topU: number, botU: number, hw: number, y0: number, y1: number, k: number): void => {
    // Three columns (edge, middle, edge) by four rows that fade in and out at the ends; the band leans top to bottom.
    const rows = [0, 0.25, 0.75, 1];
    const fade = [0, 1, 1, 0];
    const at = (col: number, row: number): [number, number, number] => {
      const v = rows[row] as number;
      const u = botU + (topU - botU) * v + (col - 1) * hw;
      return [MK.bx - W.hw + u * 2 * W.hw, y0 + (y1 - y0) * v, col === 1 ? k * gain * (fade[row] as number) : 0];
    };
    for (let c = 0; c < 2; c++)
      for (let r = 0; r < 3; r++) {
        const q = [at(c, r), at(c + 1, r), at(c + 1, r + 1), at(c, r), at(c + 1, r + 1), at(c, r + 1)];
        for (const [x, y, v] of q) {
          pos.push(x, y, z);
          col.push(v, v, v * 1.04);
        }
      }
  };
  band(0.66, 0.3, 0.13, W.y0, W.top, 0.12);
  band(0.86, 0.56, 0.05, W.y0 + 0.03, W.top - 0.05, 0.2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  return g;
}
