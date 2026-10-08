import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import { practicalLevel, type Practical } from '../../../render/materials';
import type { ResolvedLook } from '../../../render/look';
import { createPuddle } from '../../../render/puddle';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule } from '../../region';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { PropBatch } from '../../prefabs/batch';
import { SurfaceKit, tileForMaterial, tileOf, tiledBox } from '../../prefabs/geom';
import { wallSconce } from '../../prefabs/lamp';
import { projectUV, type V3 } from '../../prefabs/parts';
import { eraFilter, type Placement } from '../../prefabs/placement';
import { PropKit } from '../../prefabs/propKit';
import { scatter, splitScatter } from '../../prefabs/scatter';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import type { SignSpec } from '../../signage/draw';
import { ensureSignageFonts } from '../../signage/draw';
import { PupGroup } from '../../../actors/pup/pup';
import { RAT_VARIANTS } from '../../../actors/rat';
import { DEN_PREFABS } from './props';
import { createFloodFx } from './floodFx';
import {
  BENCH,
  BRIDGE,
  CHEST,
  CHEST_GAP,
  DEN,
  DEN_ANCHORS,
  DEN_CLIMBABLES,
  DEN_HIDE_SPOTS,
  DEN_PUPS,
  GRATE,
  HATCH,
  KITCHEN_PIPE,
  NESTS,
  PANTRY,
  PIER,
  PUP_BELLY_Y,
  SCATTER_AVOID,
  SHRINE,
  STALL,
  STOVE,
  TETSU,
  TRENCH,
  WARDROBE,
  ceilingAt,
  vaultShape,
} from './layout';

/**
 * The Nezumi-gumi den (regions.json "den"): a 6 x 4 m brick sewer chamber under Hotaru Ramen. Layout and numbers live in
 * `layout.ts`, the den only props in `props.ts`. Warm candle pools (shrine, stove, nest, lantern) against cold sewer
 * blue; the grate over Tetsu's mat drips; the era `past` is the younger clan: no Denki workshop, fresh flood marks, mud.
 */

const HALF_PI = Math.PI / 2;
const WALL_EXTRA = 0.6; // gable walls and pier reach above the vault so nothing leaks light behind them

interface FlickerLight {
  practical: Practical;
  phase: number;
}

/** A hand-made ribbon with a jagged top edge, in the XY plane facing +z: a flood mark along a wall. */
function floodBandGeometry(length: number, topY: number, jag: number, seed: number): THREE.BufferGeometry {
  const n = Math.max(6, Math.round(length / 0.12));
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const x = -length / 2 + (i / n) * length;
    const wob = Math.sin(i * 1.7 + seed) * 0.5 + Math.sin(i * 0.63 + seed * 2.1) * 0.5;
    pos.push(x, 0, 0, x, topY + wob * jag, 0);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array<number>(pos.length / 3 * 3).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

async function build(ctx: BuildContext, variant: { time: string; weather: string; era: string }): Promise<BuiltRegion> {
  const past = variant.era === 'past';
  const root = new THREE.Group();
  root.name = 'den';
  const propKit = new PropKit().register(DEN_PREFABS);
  const kit: SurfaceKit = propKit.surfaces;
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const flickers: FlickerLight[] = [];
  const disposers: Array<() => void> = [];
  const hasDom = typeof document !== 'undefined';

  // ---- Materials. Albedo is pulled down so the candle pools carry the scene (noir, not flat).
  const brick = kit.surface({ texture: 'tex_sewer_brick_wet', tint: 0xffffff });
  const brickDark = kit.surface({ texture: 'tex_sewer_brick_wet', tint: 0xf0e8e0 });
  // Den floor (P2-072): warm neutral grey under the lanterns (the old cool tint plus the neon env read purple and teal), only
  // damp in rain (a sheltered vault floor, not a street), real size grit and faint bumps from materials.json.
  const concrete = kit.surface({ texture: 'tex_concrete_wet', tint: 0xd9d2c8, wet: { wetRoughness: 0.72, darken: 0.82, envBoost: 0.7 } });
  const slime = kit.surface({ texture: 'tex_drain_slime', tint: 0x6f8478 });
  const steel = kit.surface({ texture: 'tex_steel_brushed', tint: 0x9aa0a8 });
  const rust = kit.surface({ texture: 'tex_metal_rust', tint: 0xcdbba5 });
  const water = kit.surface({ color: 0x0a1218, roughness: 0.12, metalness: 0.32, wet: false });
  water.transparent = true;
  water.opacity = 0.9;
  water.depthWrite = false;

  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, opts: { cast?: boolean; receive?: boolean; rot?: V3 } = {}): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (opts.rot) m.rotation.set(...opts.rot);
    m.castShadow = opts.cast ?? false;
    m.receiveShadow = opts.receive ?? true;
    root.add(m);
    return m;
  };

  /** One axis aligned solid: collider and the matching tiled visual. Big flat walls do not cast shadows (acne under the grazing key). */
  const solid = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface = 'concrete', cast = false): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
    const sx = max[0] - min[0];
    const sy = max[1] - min[1];
    const sz = max[2] - min[2];
    mesh(tiledBox(sx, sy, sz, tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], { cast });
  };

  const T = DEN.wallThickness;
  const top = DEN.vaultTop + WALL_EXTRA;
  // ---- Floor: west and east of the trench, the trench bed in slime brick.
  solid([DEN.x0, -0.3, DEN.z0], [TRENCH.x0, 0, DEN.z1], concrete, 'floor_west', 'concrete');
  solid([TRENCH.x1, -0.3, DEN.z0], [DEN.x1, 0, DEN.z1], concrete, 'floor_east', 'concrete');
  solid([TRENCH.x0, -0.4, DEN.z0], [TRENCH.x1, -TRENCH.depth, DEN.z1], slime, 'trench_bed', 'water');
  // Ramp out of the trench at the north end: its top climbs from the bed at z = -1.4 to the floor at z = -2.
  {
    const run = TRENCH.rampZ1 - TRENCH.rampZ0;
    const ang = Math.atan(TRENCH.depth / run);
    const len = Math.hypot(run, TRENCH.depth);
    const mz = (TRENCH.rampZ0 + TRENCH.rampZ1) / 2;
    const my = -TRENCH.depth / 2;
    const w = TRENCH.x1 - TRENCH.x0;
    const thick = 0.04;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang);
    // The slab's top face passes through (mz, my); the centre sits half a thickness below along the slab normal.
    const nrm = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const cy = my - (nrm.y * thick) / 2;
    const cz = mz - (nrm.z * thick) / 2;
    colliders.push({ shape: 'box', pos: [(TRENCH.x0 + TRENCH.x1) / 2, cy, cz], half: [w / 2, thick / 2, len / 2], rot: [q.x, q.y, q.z, q.w], tag: 'trench_ramp', surface: 'concrete' });
    mesh(tiledBox(w, thick, len, tileOf('tex_concrete_wet')), concrete, [(TRENCH.x0 + TRENCH.x1) / 2, cy, cz], { rot: [ang, 0, 0] });
  }
  // Water in the trench, 4 cm deep over the bed.
  const waterPlane = mesh(new THREE.PlaneGeometry(TRENCH.x1 - TRENCH.x0, DEN.z1 - DEN.z0 - 0.02), water, [(TRENCH.x0 + TRENCH.x1) / 2, -TRENCH.depth + 0.04, 0], { rot: [-HALF_PI, 0, 0], receive: false });
  waterPlane.renderOrder = 1;
  // The south end of the trench runs out through a culvert: a dark arch with iron bars (drain_exit).
  {
    const cx = (TRENCH.x0 + TRENCH.x1) / 2;
    const arch = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.3), kit.track(new THREE.MeshBasicMaterial({ color: 0x020305 })));
    arch.position.set(cx, 0.12, DEN.z1 - 0.004);
    arch.rotation.y = Math.PI;
    geos.push(arch.geometry);
    root.add(arch);
    for (let i = 0; i < 7; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.3, 6), steel);
      bar.position.set(cx - 0.15 + i * 0.05, 0.12, DEN.z1 - 0.03);
      geos.push(bar.geometry);
      root.add(bar);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.05), steel);
    lintel.position.set(cx, 0.27, DEN.z1 - 0.025);
    geos.push(lintel.geometry);
    root.add(lintel);
  }

  // ---- Outer walls (inner faces are what the camera sees). Gable ends are taller so the vault never shows daylight behind them.
  solid([DEN.x0 - T, -0.3, DEN.z0 - T], [DEN.x1 + T, top, DEN.z0], brick, 'wall_north');
  solid([DEN.x0 - T, -0.3, DEN.z1], [DEN.x1 + T, top, DEN.z1 + T], brick, 'wall_south');
  solid([DEN.x0 - T, -0.3, DEN.z0], [DEN.x0, top, DEN.z1], brick, 'wall_west');
  solid([DEN.x1, -0.3, DEN.z0], [DEN.x1 + T, top, DEN.z1], brick, 'wall_east');
  // Brick pier with the arch opening over Miso's chest (the chest closes the opening up to 45 cm).
  solid([PIER.x0, 0, PIER.z0], [PIER.x1, top, PIER.z1], brickDark, 'pier');
  solid([PIER.x0, PIER.archBottom, PIER.z1], [PIER.x1, top, DEN.z1], brickDark, 'pier_lintel');

  // ---- Vault: a segmental brick arch along x, seen from inside.
  const v = vaultShape();
  {
    const arc = v.radius * 2 * v.halfAngle;
    const g = new THREE.CylinderGeometry(v.radius, v.radius, DEN.x1 - DEN.x0, 40, 1, true, -HALF_PI - v.halfAngle, 2 * v.halfAngle);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const tile = tileOf('tex_sewer_brick_wet');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (arc / tile), uv.getY(i) * ((DEN.x1 - DEN.x0) / tile));
    g.rotateZ(-HALF_PI);
    const vault = new THREE.Mesh(g, (() => {
      const m = kit.surface({ texture: 'tex_sewer_brick_wet', tint: 0xf0e6dc });
      m.side = THREE.BackSide;
      return m;
    })());
    vault.position.set(0, v.centerY, 0);
    vault.receiveShadow = true;
    geos.push(g);
    root.add(vault);
  }
  // Arch ribs over the pilasters, and the pilasters themselves (10 cm proud of the side walls).
  const ribX = [-2.25, 1.2, 2.75];
  for (const x of ribX) {
    const arcLen = 2 * v.halfAngle;
    const rib = new THREE.TorusGeometry(v.radius - 0.04, 0.05, 5, 28, arcLen);
    rib.rotateZ(HALF_PI - arcLen / 2);
    rib.rotateY(HALF_PI);
    projectUV(rib, tileOf('tex_sewer_brick_wet'));
    rib.translate(x, v.centerY, 0);
    mesh(rib, brickDark, [0, 0, 0]);
    for (const s of [-1, 1]) {
      const zc = s * (DEN.z1 - 0.05);
      solid([x - 0.14, 0, zc - 0.05], [x + 0.14, DEN.wallTop, zc + 0.05], brickDark, `pilaster_${s < 0 ? 'n' : 's'}_${x}`);
    }
  }
  // Pier rib: the pier is the thick arch of the chamber.
  {
    const arcLen = 2 * v.halfAngle;
    const rib = new THREE.TorusGeometry(v.radius - 0.04, 0.07, 5, 28, arcLen);
    rib.rotateZ(HALF_PI - arcLen / 2);
    rib.rotateY(HALF_PI);
    projectUV(rib, tileOf('tex_sewer_brick_wet'));
    rib.translate((PIER.x0 + PIER.x1) / 2, v.centerY, 0);
    mesh(rib, brickDark, [0, 0, 0]);
  }

  // ---- Flood marks: a faint old line in the present, a fresh brown tide mark in the past.
  {
    const bandMat = kit.track(
      new THREE.MeshStandardMaterial({
        color: past ? 0x120a04 : 0x23201c,
        roughness: past ? 0.35 : 0.95,
        metalness: 0,
        transparent: true,
        opacity: past ? 0.7 : 0.34,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    const lineMat = kit.track(
      new THREE.MeshStandardMaterial({ color: past ? 0xa89470 : 0x3a342c, roughness: 0.8, transparent: true, opacity: past ? 0.75 : 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
    );
    const level = past ? 0.62 : 0.5;
    const walls: Array<{ len: number; pos: V3; yaw: number }> = [
      { len: DEN.x1 - DEN.x0, pos: [0, 0, DEN.z0 + 0.003], yaw: 0 },
      { len: DEN.x1 - DEN.x0, pos: [0, 0, DEN.z1 - 0.003], yaw: Math.PI },
      { len: DEN.z1 - DEN.z0, pos: [DEN.x0 + 0.003, 0, 0], yaw: HALF_PI },
      { len: DEN.z1 - DEN.z0, pos: [DEN.x1 - 0.003, 0, 0], yaw: -HALF_PI },
    ];
    walls.forEach((w, i) => {
      const body = floodBandGeometry(w.len, level, 0.05, i * 3.1);
      const line = floodBandGeometry(w.len, level + 0.025, 0.05, i * 3.1);
      // The line is only the top 2.5 cm: lift its bottom edge to the body top by sharing the wobble and shifting the base.
      const lp = line.getAttribute('position') as THREE.BufferAttribute;
      const bp = body.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < lp.count; k += 2) lp.setY(k, bp.getY(k + 1) - 0.002);
      mesh(body, bandMat, w.pos, { rot: [0, w.yaw, 0], receive: false });
      mesh(line, lineMat, w.pos, { rot: [0, w.yaw, 0], receive: false });
    });
  }

  // ---- Wet pipe across the trench (M01 sprint). Its top is 6 cm over the floor; the ends sink into the banks.
  {
    const len = BRIDGE.x1 - BRIDGE.x0;
    const g = new THREE.CylinderGeometry(BRIDGE.radius, BRIDGE.radius, len, 18);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.35, uv.getY(i) * (len / tileOf('tex_metal_rust')));
    g.rotateZ(HALF_PI);
    const cx = (BRIDGE.x0 + BRIDGE.x1) / 2;
    mesh(g, rust, [cx, BRIDGE.topH - BRIDGE.radius, BRIDGE.z], { cast: true });
    colliders.push(boxFromBounds([BRIDGE.x0, 0, BRIDGE.z - 0.05], [BRIDGE.x1, BRIDGE.topH, BRIDGE.z + 0.05], { tag: 'wet_pipe', surface: 'metal' }));
    for (const x of [BRIDGE.x0 + 0.05, cx, BRIDGE.x1 - 0.05]) {
      const ring = new THREE.TorusGeometry(BRIDGE.radius + 0.004, 0.009, 6, 18);
      ring.rotateY(HALF_PI);
      mesh(ring, steel, [x, BRIDGE.topH - BRIDGE.radius, BRIDGE.z], { cast: true });
    }
    // Green slime on the pipe's underside where it drips, and a bolt row on the coupling.
    for (let i = 0; i < 6; i++) {
      const bolt = new THREE.SphereGeometry(0.006, 6, 5);
      const a = (i / 6) * Math.PI * 2;
      mesh(bolt, steel, [cx + 0.011 * 0 + 0.0, BRIDGE.topH - BRIDGE.radius + Math.cos(a) * (BRIDGE.radius + 0.012), BRIDGE.z + Math.sin(a) * (BRIDGE.radius + 0.012)]);
    }
  }

  // Flood sheet: when M01 floods the trench, water runs over the top of the pipe (a thin translucent half shell).
  const floodSheetMat = kit.track(new THREE.MeshBasicMaterial({ color: 0x5fe0d0, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  const floodSheet = (() => {
    const len = BRIDGE.x1 - BRIDGE.x0 - 0.04;
    const g = new THREE.CylinderGeometry(BRIDGE.radius + 0.005, BRIDGE.radius + 0.005, len, 18, 1, true, 0, Math.PI);
    g.rotateZ(HALF_PI);
    const m = mesh(g, floodSheetMat, [(BRIDGE.x0 + BRIDGE.x1) / 2, BRIDGE.topH - BRIDGE.radius, BRIDGE.z], { receive: false });
    m.renderOrder = 2;
    m.visible = false;
    return m;
  })();
  const pipeCollider: ColliderDesc = boxFromBounds([BRIDGE.x0, 0, BRIDGE.z - 0.05], [BRIDGE.x1, BRIDGE.topH, BRIDGE.z + 0.05], { tag: 'wet_pipe', surface: 'metal' });
  const flood = { level: 0, shown: 0, blocked: false };
  const floodFx = createFloodFx(root, geos, (m) => kit.track(m));

  // ---- Kitchen pipe: a tee on the north wall whose mouth is the way up to Hotaru Ramen (anchor kitchen_pipe).
  {
    const x = KITCHEN_PIPE.x;
    const z0 = KITCHEN_PIPE.z;
    const branch = new THREE.CylinderGeometry(0.085, 0.085, 0.22, 16, 1, true);
    branch.rotateX(HALF_PI);
    const hollow = kit.surface({ texture: 'tex_metal_rust', tint: 0xcdbba5 });
    hollow.side = THREE.DoubleSide;
    mesh(branch, hollow, [x, 0.085, z0 + 0.11], { cast: true });
    const mouth = new THREE.CircleGeometry(0.08, 16);
    mesh(mouth, kit.track(new THREE.MeshBasicMaterial({ color: 0x020305 })), [x, 0.085, z0 + 0.03], { receive: false });
    const rim = new THREE.TorusGeometry(0.087, 0.009, 6, 20);
    mesh(rim, steel, [x, 0.085, z0 + 0.22], { cast: true });
    const rise = new THREE.CylinderGeometry(0.07, 0.07, 2.2, 14);
    mesh(rise, rust, [x, 1.2, z0 + 0.075], { cast: true });
    const elbow = new THREE.SphereGeometry(0.08, 12, 10);
    mesh(elbow, rust, [x, 0.12, z0 + 0.075], { cast: true });
    for (const y of [0.55, 1.1, 1.65]) {
      const strap = new THREE.TorusGeometry(0.073, 0.006, 5, 14);
      strap.rotateX(HALF_PI);
      mesh(strap, steel, [x, y, z0 + 0.075]);
    }
    colliders.push(boxFromBounds([x - 0.085, 0, z0], [x + 0.085, 0.17, z0 + 0.22], { tag: 'kitchen_pipe', surface: 'metal' }));
    colliders.push(boxFromBounds([x - 0.07, 0.17, z0], [x + 0.07, 1.9, z0 + 0.145], { tag: 'kitchen_pipe_rise', surface: 'metal' }));
  }

  // ---- Props: every placement goes through one batch (instanced when repeated, merged otherwise).
  const batch = new PropBatch(propKit, { origin: [DEN.x0, DEN.z0], cell: 20 });
  const place: Placement[] = [];
  const at = (id: string, x: number, y: number, z: number, yaw = 0, extra: Partial<Placement> = {}): void => {
    place.push({ id, pos: [x, y, z], yaw, ...extra });
  };
  at('den_shrine', SHRINE.cx, 0, SHRINE.cz);
  at('den_chest', CHEST.cx, 0, CHEST.cz);
  at('den_stove', STOVE.cx, 0, STOVE.cz);
  at('den_pantry', PANTRY.cx, 0, PANTRY.cz);
  at('den_stall', STALL.cx, 0, STALL.cz);
  at(past ? 'den_bench_past' : 'den_bench', BENCH.cx, 0, BENCH.cz);
  at('den_tetsu_mat', TETSU.cx, 0, TETSU.cz);
  at('den_wardrobe', WARDROBE.cx, 0, WARDROBE.cz, HALF_PI);
  at('den_hatch', HATCH.x, 0, HATCH.z, -HALF_PI);
  at('den_lantern', STALL.cx + 0.2, 0.5, STALL.cz - 0.19);
  at('den_lantern', STOVE.cx + 0.45, 1.1, STOVE.cz + 0.45, 0, { scale: 0.8 });
  at('den_lantern', -1.75, 1.05, 0.35, 0.6, { scale: 1.2 });
  at('den_led_garland', 1.9, 1.85, -0.95);
  at('den_led_garland', 1.9, 1.95, 0.6);
  // Receipt nests: Haru's bed, two spare ones in the west room, three pups' nests by the hatch.
  at('den_nest', NESTS.haru.x, 0, NESTS.haru.z, 0.3, { scale: 0.85 });
  for (const [i, n] of NESTS.extra.entries()) at('den_nest', n.x, 0, n.z, i * 1.9, { scale: 0.8 });
  for (const [i, n] of NESTS.pups.entries()) at('den_nest', n.x, 0, n.z, i * 2.3, { scale: 0.62, tint: i === 1 ? 0xe8dccc : 0xffffff });
  // Sleeping pups in the nests by the hatch: real actors with a wake meter (M01 sneaks past them). The noise bus is
  // attached in onPhysics, so until then they just sleep.
  const pups = new PupGroup(
    NESTS.pups.map((n, i) => {
      const d = DEN_PUPS[i] ?? DEN_PUPS[0];
      return { id: d.id, pos: [n.x, PUP_BELLY_Y, n.z] as [number, number, number], yaw: d.yaw, look: { ...RAT_VARIANTS.kobu, id: d.id, fur: d.fur, belly: d.belly, scale: 0.8, seed: 53 + i * 7 } };
    }),
  );
  root.add(pups.object);
  disposers.push(() => pups.dispose());
  // A sleeping pup is a small solid lump: the rat goes around it, never through it.
  for (const n of NESTS.pups) colliders.push(boxFromBounds([n.x - 0.06, PUP_BELLY_Y, n.z - 0.06], [n.x + 0.06, PUP_BELLY_Y + 0.045, n.z + 0.06], { tag: 'pup', surface: 'cloth' }));
  // Candles: nest, shrine pair, and the little one on Tetsu's mat; stove side caps and cans as hiding cover.
  at('candle_stub', -2.82, 0, 0.3);
  at('candle_stub', SHRINE.cx - 0.2, SHRINE.h, SHRINE.cz - 0.22);
  at('candle_stub', SHRINE.cx + 0.2, SHRINE.h, SHRINE.cz - 0.22);
  at('candle_stub', TETSU.cx + 0.35, TETSU.top, TETSU.cz + 0.22, 0, { scale: 0.8 });
  for (const [i, p] of ([[0.38, -1.5], [0.46, -1.42], [0.3, -1.6]] as const).entries()) at('can_drink', p[0], 0, p[1], i * 2, { tint: i === 1 ? 0xe0a040 : 0xd8433a, rot: i === 2 ? [0, 0, HALF_PI] : [0, 0, 0] });
  place.push({ id: 'trash_bag', pos: [-2.7, 0, 1.78], yaw: 0.4, scale: 0.42 });
  // Denki's LED bead strings lie across his bench (modern: dropped in the past).
  at('led_beads', BENCH.cx - 0.05, 0.23, BENCH.cz - 0.05, 0.3);
  at('cable_coil', BENCH.cx - 0.3, 0.23, BENCH.cz + 0.08, 0.5, { scale: 0.35 });
  // Chopsticks, bowls and loose thimbles around Miso's corner; coins and a bundle of rubber bands at the shop.
  at('chopsticks', STOVE.cx + 0.1, 0, STOVE.cz + 0.4, 0.4);
  at('bowl_ramen', STOVE.cx + 0.28, 0, STOVE.cz + 0.5, 0, { scale: 0.45 });
  at('thimble', -0.1, 0, 0.8, 0.0);
  at('coin', -0.3, 0, 1.2, 0.5);
  at('coin_stack', -0.2, 0, 1.18);
  at('matchbox', 0.15, 0, 0.9, 0.9);
  at('rubber_band', 0.2, 0, 1.1, 0.4);
  // The shrine gets its own coin.
  at('coin', SHRINE.cx + 0.05, 0, SHRINE.cz + 0.55, 0.3);

  // Clutter: seeded scatter of the den theme (caps, coins, steel balls, receipts) around the furniture.
  const clutter = scatter({
    seed: past ? 'den_past' : 'den_present',
    area: { min: [DEN.x0 + 0.08, DEN.z0 + 0.08], max: [DEN.x1 - 0.08, DEN.z1 - 0.08] },
    theme: 'den',
    density: past ? 3.2 : 5.2,
    avoid: SCATTER_AVOID,
    avoidMargin: 0.04,
  });
  const split = splitScatter(clutter);
  place.push(...split.props);
  batch.placeAll(eraFilter(place, past ? 'past' : 'present', (id) => propKit.def(id)));
  const built = batch.build();
  root.add(built.group);
  colliders.push(...built.colliders);
  disposers.push(() => built.dispose());

  // Cords: the middle lantern hangs from the vault, the garlands from hooks in it.
  {
    const cordMat = kit.track(new THREE.MeshBasicMaterial({ color: 0x14130f }));
    const cord = (x: number, z: number, y0: number): void => {
      const y1 = ceilingAt(z) + 0.01;
      const g = new THREE.CylinderGeometry(0.0015, 0.0015, y1 - y0, 4);
      mesh(g, cordMat, [x, (y0 + y1) / 2, z], { receive: false });
    };
    cord(STOVE.cx + 0.45, STOVE.cz + 0.45, 1.1 + 0.08 * 0.8);
    cord(-1.75, 0.35, 1.05 + 0.098 * 1.2);
    cord(STALL.cx + 0.2, STALL.cz - 0.19, 0.5 + 0.098);
    if (!past) {
      cord(1.1, -0.95, 1.85 + 0.156);
      cord(2.7, -0.95, 1.85 + 0.156);
      cord(1.1, 0.6, 1.95 + 0.156);
      cord(2.7, 0.6, 1.95 + 0.156);
    }
  }

  // ---- Decals (the delivered grime, ring, receipt and footprint art).
  const decals = new DecalBatch(20, [DEN.x0, DEN.z0]);
  const d = (id: string, x: number, z: number, yaw: number, scale = 1, y = 0): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale });
  decals.addAll(split.decals.map((it) => d(it.id, it.pos[0], it.pos[2], it.yaw, it.scale)));
  decals.addAll([
    d('decal_water_ring', STOVE.cx + 0.05, STOVE.cz + 0.38, 0.4, 1.1),
    d('decal_water_ring', TETSU.cx + 0.4, TETSU.cz + 0.62, 1.3, 1.4),
    d('decal_water_ring', 1.5, -0.3, 0.2, 1.0),
    // P2-072: smudges at about 0.6 m, not 1.3 m (a 1.3 m oil blob read as one huge colour patch from rat height).
    d('decal_grime_smudge', -1.5, 0.2, 0.5, 1.0),
    d('decal_grime_smudge', 0.1, 0.4, 2.1, 0.9),
    d('decal_grime_smudge', 2.2, -0.2, 1.1, 1.1),
    d('decal_receipt_crumpled', NESTS.haru.x + 0.5, NESTS.haru.z - 0.5, 0.7, 0.9),
    d('decal_receipt_crumpled', -1.3, 1.0, 2.0, 0.9),
    d('decal_receipt_crumpled', NESTS.pups[0].x - 0.5, NESTS.pups[0].z - 0.4, 0.3, 0.9),
    d('decal_cigarette_butts', STALL.cx + 0.6, 1.3, 0.2, 0.8),
  ]);
  if (past) {
    // The flood left mud: footprints and smears along the middle of the floor.
    for (let i = 0; i < 12; i++) decals.add(d('decal_muddy_footprint', -2.2 + i * 0.42, -0.2 + Math.sin(i * 1.7) * 0.8, i * 1.3, 1.1));
    decals.add(d('decal_grime_smudge', -0.5, -0.2, 0.9, 3.4));
    decals.add(d('decal_grime_smudge', 1.8, 0.2, 2.2, 3.2));
  }
  // Wall decals: rust streaks under the pipes, the pups' scribbles by the nests.
  const wallDecal = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'wall' });
  decals.addAll([
    wallDecal('decal_rust_streak', KITCHEN_PIPE.x + 0.14, 0.7, DEN.z0 + 0.004, 0, 1.5),
    wallDecal('decal_rust_streak', STOVE.cx - 0.12, 1.2, DEN.z0 + 0.004, 0, 1.3),
    wallDecal('decal_grime_smudge', -1.2, 1.1, DEN.z0 + 0.004, 0, 1.3),
    wallDecal('decal_grime_smudge', PIER.x0 - 0.004, 0.85, -1.0, -HALF_PI, 1.2),
    wallDecal('decal_grime_smudge', PIER.x0 - 0.004, 0.35, -0.1, -HALF_PI, 1.0),
    wallDecal('decal_rust_streak', PIER.x0 - 0.004, 1.2, -1.55, -HALF_PI, 1.4),
    wallDecal('decal_rust_streak', PIER.x1 + 0.004, 1.1, -0.7, HALF_PI, 1.3),
    wallDecal('decal_grime_smudge', 0.5, 0.5, DEN.z1 - 0.004, Math.PI, 1.4),
    wallDecal('decal_grime_smudge', DEN.x0 + 0.004, 0.8, 0.9, HALF_PI, 1.3),
  ]);
  if (!past) decals.add(wallDecal('decal_graffiti_shapes', DEN.x1 - 0.004, 0.3, 0.45, -HALF_PI, 0.34));
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());

  // ---- Puddles: under the pipe drip on the trench side, by the stove, and (past) a wide fresh flood film.
  const puddles: THREE.Mesh[] = [];
  const addPuddle = (x: number, z: number, rx: number, rz: number, seed: number): void => {
    const p = createPuddle(ctx.quality, { rx, rz, seed, y: 0.003 });
    p.position.x = x;
    p.position.z = z;
    root.add(p);
    puddles.push(p);
    p.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) geos.push(m.geometry);
    });
  };
  addPuddle(TETSU.cx + 0.5, TETSU.cz + 0.58, 0.18, 0.12, 2.1);
  addPuddle(0.05, 0.9, 0.2, 0.14, 4.4);
  if (past) {
    addPuddle(-1.8, -0.2, 0.5, 0.3, 1.2);
    addPuddle(1.8, -0.35, 0.45, 0.25, 7.2);
  }

  // ---- Grate in the vault over Tetsu's mat: a cold panel behind iron bars, a cold light, a drip into the catch bowl.
  const gz = GRATE.z;
  const gy = ceilingAt(gz) - 0.012;
  const gTilt = Math.atan2(gz, Math.sqrt(v.radius * v.radius - gz * gz));
  const grate = new THREE.Group();
  grate.position.set(GRATE.x, gy, gz);
  grate.rotation.x = gTilt;
  const panelMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x0c1118, emissive: 0x9ec4ff, emissiveIntensity: 1.2, roughness: 1 }));
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(GRATE.w, GRATE.d), panelMat);
  panel.rotation.x = HALF_PI; // faces down
  grate.add(panel);
  geos.push(panel.geometry);
  const ironMat = kit.surface({ color: 0x15181d, roughness: 0.5, metalness: 0.7 });
  const frameGeo: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(GRATE.w + 0.04, 0.02, 0.025),
    new THREE.BoxGeometry(GRATE.w + 0.04, 0.02, 0.025),
    new THREE.BoxGeometry(0.025, 0.02, GRATE.d),
    new THREE.BoxGeometry(0.025, 0.02, GRATE.d),
  ];
  const fp: Array<[number, number]> = [[0, -GRATE.d / 2], [0, GRATE.d / 2], [-GRATE.w / 2, 0], [GRATE.w / 2, 0]];
  frameGeo.forEach((g, i) => {
    const m = new THREE.Mesh(g, ironMat);
    m.position.set(fp[i]?.[0] ?? 0, -0.012, fp[i]?.[1] ?? 0);
    grate.add(m);
    geos.push(g);
  });
  for (let i = 0; i < 9; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.018, GRATE.d), ironMat);
    bar.position.set(-GRATE.w / 2 + 0.03 + (i / 8) * (GRATE.w - 0.06), -0.011, 0);
    grate.add(bar);
    geos.push(bar.geometry);
  }
  root.add(grate);
  const coldLight = new THREE.PointLight(0xaecbff, 1.6, 4.5, 1.7);
  coldLight.position.set(GRATE.x, gy - 0.35, gz - 0.2);
  root.add(coldLight);

  // Drip: one drop falls from the grate into the catch bowl on the mat; a ring spreads in the bowl. Second drip: the pipe over the trench.
  const dropGeo = new THREE.SphereGeometry(0.0045, 6, 5);
  const dropMat = kit.track(new THREE.MeshBasicMaterial({ color: 0xcfe4ff }));
  const ringGeo = new THREE.RingGeometry(0.6, 1, 20);
  geos.push(dropGeo, ringGeo);
  const bowlPos = new THREE.Vector3(TETSU.cx + 0.18, TETSU.top + 0.004, TETSU.cz + 0.2);
  const drips: Array<{ drop: THREE.Mesh; ring: THREE.Mesh; mat: THREE.MeshBasicMaterial; from: THREE.Vector3; to: THREE.Vector3; period: number; offset: number }> = [];
  const addDrip = (from: THREE.Vector3, to: THREE.Vector3, period: number, offset: number): void => {
    const drop = new THREE.Mesh(dropGeo, dropMat);
    drop.scale.set(1, 2.2, 1);
    const mat = kit.track(new THREE.MeshBasicMaterial({ color: 0xcfe4ff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    const ring = new THREE.Mesh(ringGeo, mat);
    ring.rotation.x = -HALF_PI;
    ring.position.copy(to);
    root.add(drop, ring);
    drips.push({ drop, ring, mat, from, to, period, offset });
  };
  addDrip(new THREE.Vector3(bowlPos.x, gy - 0.04, bowlPos.z), bowlPos, 1.7, 0);
  addDrip(new THREE.Vector3(0.6, BRIDGE.topH - 0.04, BRIDGE.z + 0.1), new THREE.Vector3(0.6, -TRENCH.depth + 0.042, BRIDGE.z + 0.1), 2.3, 0.9);
  // Catch bowl on the mat.
  {
    const outer: Array<[number, number]> = [[0, 0], [0.026, 0], [0.034, 0.012], [0.04, 0.03]];
    const inner: Array<[number, number]> = [[0.04, 0.03], [0.036, 0.028], [0.027, 0.012], [0, 0.008]];
    const bowlMat = kit.surface({ color: 0x8a8e96, roughness: 0.35, metalness: 0.8, wet: false });
    const o = new THREE.LatheGeometry(outer.map(([r, y]) => new THREE.Vector2(r, y)), 16);
    const i = new THREE.LatheGeometry(inner.map(([r, y]) => new THREE.Vector2(r, y)), 16);
    mesh(o, bowlMat, [bowlPos.x, TETSU.top, bowlPos.z], { cast: true });
    mesh(i, bowlMat, [bowlPos.x, TETSU.top, bowlPos.z]);
    const wm = new THREE.Mesh(new THREE.CircleGeometry(0.03, 14), kit.track(new THREE.MeshBasicMaterial({ color: 0x1a2c3c })));
    wm.rotation.x = -HALF_PI;
    wm.position.set(bowlPos.x, TETSU.top + 0.019, bowlPos.z);
    geos.push(wm.geometry);
    root.add(wm);
    bowlPos.y = TETSU.top + 0.02;
    drips[0]?.ring.position.copy(bowlPos);
  }

  // ---- Light. Motivated practicals (STYLE_BIBLE): candle pools, stove fire, lantern, Denki's lamp, the teal hatch lamp.
  const candle = (pos: V3, color: number, intensity: number, distance: number, phase: number): void => {
    const light = new THREE.PointLight(color, intensity, distance, 1.7);
    light.position.set(...pos);
    root.add(light);
    const practical: Practical = { light, lightBase: intensity, minOn: 0.5 };
    practicals.push(practical);
    flickers.push({ practical, phase });
  };
  // P2-071: about 20% up from the first pass, the night den sat just under the readability WARN line (mean 0.084).
  candle([-1.75, 1.12, 0.35], 0xff7a4a, 1.85, 4.4, 0.9);
  candle([SHRINE.cx, SHRINE.h + 0.07, SHRINE.cz + 0.2], 0xffa04a, 3.8, 4.4, 1.7);
  candle([STOVE.cx - 0.08, 0.12, STOVE.cz + 0.3], 0xff8a3a, 2.3, 3.4, 2.9);
  candle([TETSU.cx + 0.35, TETSU.top + 0.1, TETSU.cz + 0.15], 0xffb061, 1.45, 3.0, 6.1);
  candle(past ? [BENCH.cx + 0.1, 0.4, BENCH.cz + 0.3] : [BENCH.cx + 0.3, 0.46, BENCH.cz + 0.1], past ? 0xffb061 : 0x9fe6ff, past ? 1.2 : 1.7, 3.2, 5.3);
  const hatchLamp = wallSconce(kit, { pos: [DEN.x1 - 0.015, 0.78, HATCH.z], yaw: -HALF_PI, color: 0x5ff2c8, intensity: 1.35, distance: 3.8 });
  root.add(hatchLamp.group);
  practicals.push(...hatchLamp.practicals);
  geos.push(...hatchLamp.geos);

  // ---- Signage (needs a DOM canvas; skipped in Node tests). Every text is from the word list.
  const signs: SignBuild[] = [];
  if (hasDom) {
    await ensureSignageFonts();
    const addSign = (spec: SignSpec, pos: V3, yaw: number): void => {
      const s = buildSign(spec, kit);
      s.group.position.set(...pos);
      s.group.rotation.y = yaw;
      root.add(s.group);
      signs.push(s);
      if (s.practical) practicals.push(s.practical);
    };
    addSign({ style: 'wood', lines: ['本部'], orientation: 'h', width: 0.34, height: 0.15, color: '#efe6cf', seed: 31 }, [DEN.x1 - 0.03, 0.56, HATCH.z], -HALF_PI);
    addSign({ style: 'plate', lines: ['厨房'], orientation: 'h', width: 0.3, height: 0.11, color: '#d9d4c8', seed: 32 }, [KITCHEN_PIPE.x - 0.3, 0.8, DEN.z0 + 0.004], 0);
    addSign({ style: 'plate', lines: ['鼠', '組'], orientation: 'h', width: 0.22, height: 0.22, color: '#8f2a22', ground: '#8f2a22', ink: '#e8e0d0', seed: 33 }, [SHRINE.cx, 0.95, DEN.z0 + 0.004], 0);
  }

  // ---- Anchors, camera poses, verbs.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(DEN_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: BuiltRegion['cameraPoses'] = {
    overview: pose([0.1, 2.45, 1.7], [0.1, 0, -0.3]),
    nest: pose([-1.5, 0.22, 0.3], [-2.4, 0.1, 1.0]),
    ladder: pose([-1.4, 0.2, -0.4], [-1.95, 0.25, -1.6]),
    chest: pose([-1.9, 0.18, 1.0], [-0.85, 0.15, 1.3]),
    stove: pose([-0.1, 0.22, -0.4], [-0.45, 0.12, -1.7]),
    bridge: pose([0.1, 0.2, -0.1], [1.0, 0.04, -0.5]),
    tetsu: pose([0.9, 0.2, 0.55], [1.9, 0.1, 1.3]),
    hatch: pose([1.6, 0.22, 0.2], [2.9, 0.12, -0.3]),
    bench: pose([1.4, 0.2, -0.6], [2.0, 0.2, -1.7]),
  };

  const waterTint = new THREE.Color(0x0f3d44);
  const sconcesLevel = (look: ResolvedLook): number => look.lighting.practicals;
  const update = (t: number, dt: number, look: ResolvedLook): void => {
    pups.update(dt);
    // The flood level eases toward what the mission asked for (a wave, not a pop).
    flood.shown += (flood.level - flood.shown) * Math.min(1, dt * 3);
    floodSheetMat.opacity = Math.max(0, Math.min(1, (flood.shown - 0.5) / 0.3)) * 0.55;
    floodSheet.visible = floodSheetMat.opacity > 0.01;
    // Candle flicker: two slow sines per flame; the base level follows the look (candles never go fully out).
    for (const f of flickers) {
      const k = 1 + 0.1 * Math.sin(t * 9.1 + f.phase * 3) + 0.06 * Math.sin(t * 23.7 + f.phase * 7) + 0.03 * Math.sin(t * 41.3 + f.phase);
      const p = f.practical;
      if (p.light && p.lightBase !== undefined) p.light.intensity = p.lightBase * practicalLevel(p, sconcesLevel(look)) * k;
    }
    const bright = look.variant.time === 'day' || look.flashback;
    const rainy = look.variant.weather === 'rain' || look.variant.weather === 'storm' || look.variant.weather === 'heavy_rain';
    panelMat.emissiveIntensity = bright ? 2.8 : 1.1;
    coldLight.intensity = bright ? 2.4 : 1.4;
    // Drips: faster when it rains above; the ring only shows while it spreads.
    const rate = (rainy ? 1.8 : 1) * (1 + 3 * flood.shown);
    for (const dp of drips) {
      const u = (((t * rate + dp.offset) % dp.period) + dp.period) % dp.period;
      const fall = 0.55;
      if (u < fall) {
        const k = (u / fall) ** 2;
        dp.drop.visible = true;
        dp.drop.position.lerpVectors(dp.from, dp.to, k);
        dp.mat.opacity = 0;
      } else {
        dp.drop.visible = false;
        const s = Math.min(1, (u - fall) / 0.45);
        dp.ring.scale.setScalar((0.004 + s * 0.022) * (1 + 1.2 * flood.shown));
        dp.mat.opacity = (1 - s) * 0.7;
      }
    }
    // Storm: the trench water rises a little and shivers.
    const lift = look.variant.weather === 'storm' ? 0.025 : look.variant.weather === 'rain' ? 0.01 : 0;
    const baseWater = -TRENCH.depth + 0.04 + lift;
    waterPlane.position.y = Math.min(0.004, baseWater + flood.shown * (0.004 - baseWater)) + Math.sin(t * 1.3) * 0.0015;
    // The rising water glows: brighter, greener surface, foam rim, light and splashes (floodFx) so it reads from behind the rat.
    water.emissive.setHex(0x1fb0a6);
    water.emissiveIntensity = 0.05 + 0.75 * flood.shown;
    water.color.setHex(0x0a1218).lerp(waterTint, flood.shown);
    floodFx.update(t, dt, flood.shown, flood.blocked, waterPlane.position.y);
  };

  return {
    id: 'den',
    root,
    colliders,
    anchors,
    cameraPoses,
    climbables: DEN_CLIMBABLES,
    squeezeGaps: [CHEST_GAP],
    hideSpots: DEN_HIDE_SPOTS,
    indoor: true,
    // P2-072: the damp floor mirrored the street neon env (cyan and magenta blotches); the den reflects its own warm lanterns.
    env: 'lantern',
    // P2-071 follow up: the night overview and the follow shot sat at mean 0.084 to 0.086 (WARN below 0.09).
    exposureBoost: 1.12,
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    onPhysics: (api) => {
      pups.attach(api.bus);
      const off = api.bus.on('world:flood', (e) => {
        flood.level = Math.max(0, Math.min(1, e.level));
        if (e.blocked && !flood.blocked) api.removeStatics('wet_pipe');
        else if (!e.blocked && flood.blocked) api.addStatics([pipeCollider]);
        flood.blocked = e.blocked;
      });
      disposers.push(off);
    },
    debugCommand: (cmd) => {
      if (cmd === 'pups') return pups.describe();
      if (cmd === 'flood') return { level: flood.level, shown: +flood.shown.toFixed(3), blocked: flood.blocked };
      if (cmd === 'hideSpots') return DEN_HIDE_SPOTS;
      if (cmd !== 'denInfo') return undefined;
      // What this build contains, for verify scripts: era, the bench that exists, and how many modern props were kept.
      return { era: variant.era, time: variant.time, weather: variant.weather, bench: past ? 'den_bench_past' : 'den_bench', garlands: place.filter((p) => p.id === 'den_led_garland').length, ledBeads: built.stats.placements, hideSpots: DEN_HIDE_SPOTS.length };
    },
    update,
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos) g.dispose();
      for (const s of signs) s.dispose();
      propKit.dispose();
    },
  };
}

export const den: RegionModule = {
  id: 'den',
  build: (ctx, variant) => build(ctx, variant),
};
