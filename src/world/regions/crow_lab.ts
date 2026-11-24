import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { getTexture, releaseTexture } from '../../assets/registry';
import type { ActorSpawn } from '../../actors/ai/spawn';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { wallSconce } from '../prefabs/lamp';
import { PropKit } from '../prefabs/propKit';
import { PropBatch } from '../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';
import { scatter, splitScatter } from '../prefabs/scatter';

/**
 * crow_lab (P4-006, a debug region, not in the story): an open flat roof 12 x 10 m under the day sky for the crows. Real
 * metres, x east, z north, the roof at y 0 (pale coated concrete) inside a 0.75 m parapet, the city all round beyond it.
 *
 *   hut       the stairwell hut in the south west corner (2.5 m), a steel door on its east face and a lamp over it
 *   laundry   a folding drying rack with a bed sheet over it (top 0.44 m): the cover a rat waits under (the crows' 0.6 m
 *             rule), open at its east and west ends
 *   pole      a laundry pole on two stands along the north side with towels and a shirt on pegs (no cover: hems at 0.9 m)
 *   ac        an outdoor air conditioner unit on two rails (0.14 m under it, a rat fits) in the north west, its pipes
 *             taped along the roof to the parapet
 *   crate     an upturned beer crate in the north east corner
 *   block     a concrete block east of the AC: Karasu's perch (0.14 m, a rat on the roof sees his feet), his stash of
 *             shiny things on the roof below it
 *   open      the middle of the roof: open sky, where the crow circles and dives
 *
 * Actors: `crow_a` circles over the middle 7.6 m up and roosts on the north parapet at night; Karasu (a perched NPC) on
 * the concrete block. The day variant is the crows' time; at night they roost (blind).
 */
export const CROW_LAB = {
  half: [6, 5] as [number, number],
  parapet: { h: 0.75, t: 0.2, coping: 0.05 },
  hut: { min: [-6, -5] as [number, number], max: [-3.6, -2.9] as [number, number], h: 2.5, door: { z0: -4.55, z1: -3.7, h: 2.0 } },
  laundry: { min: [0.85, -1.575] as [number, number], max: [2.35, -0.825] as [number, number], top: 0.44, hem: 0.13 },
  pole: { x0: -0.4, x1: 3.6, z: 3.1, y: 1.55 },
  ac: { min: [-3.6, 2.25] as [number, number], max: [-2.8, 2.55] as [number, number], under: 0.14, top: 0.69 },
  /** An upturned beer crate by the AC. */
  crate: { min: [4.3, 3.9] as [number, number], max: [4.75, 4.26] as [number, number], h: 0.29 },
  /** A concrete block (a roof sheet weight): Karasu's perch, low enough that a rat on the roof sees his feet and ring. */
  block: { min: [-1.3, 2.16] as [number, number], max: [-0.9, 2.44] as [number, number], h: 0.14 },
  circle: [0.6, 0, 0.6] as Vec3Tuple,
} as const;

async function build(_ctx: BuildContext, variant: { time: string; weather: string }): Promise<BuiltRegion> {
  const L = CROW_LAB;
  const night = variant.time === 'night';
  const root = new THREE.Group();
  root.name = 'crow_lab';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const [hx, hz] = L.half;
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;

  const box = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { cast?: boolean; collider?: boolean } = {}): THREE.Mesh => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface }));
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = (o.cast ?? true) && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, cast = true): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = cast && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };

  // ---- The roof: tar and gravel, the parapet with a coping, a drain in the corner.
  // A pale coated concrete roof (a crow's shadow has to read on it), the parapet darker.
  const roofMat = kit.surface({ texture: 'tex_concrete_oily', wet: variant.weather !== 'clear', tint: 0xe4e0d8 });
  const wallMat = kit.surface({ texture: 'tex_concrete_soot', wet: false, tint: 0xb8b2a8 });
  const coping = kit.surface({ texture: 'tex_concrete_soot', wet: false, tint: 0xc4beb4 });
  box([-hx - 0.3, -0.3, -hz - 0.3], [hx + 0.3, 0, hz + 0.3], roofMat, 'floor', 'concrete', { cast: false });
  const P = L.parapet;
  box([-hx - P.t, 0, -hz - P.t], [hx + P.t, P.h, -hz], wallMat, 'parapet_s', 'concrete');
  box([-hx - P.t, 0, hz], [hx + P.t, P.h, hz + P.t], wallMat, 'parapet_n', 'concrete');
  box([-hx - P.t, 0, -hz], [-hx, P.h, hz], wallMat, 'parapet_w', 'concrete');
  box([hx, 0, -hz], [hx + P.t, P.h, hz], wallMat, 'parapet_e', 'concrete');
  const cp = 0.02;
  box([-hx - P.t - cp, P.h, -hz - P.t - cp], [hx + P.t + cp, P.h + P.coping, -hz + cp], coping, 'coping', 'concrete');
  box([-hx - P.t - cp, P.h, hz - cp], [hx + P.t + cp, P.h + P.coping, hz + P.t + cp], coping, 'coping', 'concrete');
  box([-hx - P.t - cp, P.h, -hz + cp], [-hx + cp, P.h + P.coping, hz - cp], coping, 'coping', 'concrete');
  box([hx - cp, P.h, -hz + cp], [hx + P.t + cp, P.h + P.coping, hz - cp], coping, 'coping', 'concrete');

  // ---- The stairwell hut with its steel door and the lamp over it.
  const H = L.hut;
  const hutMat = kit.surface({ texture: 'tex_concrete_oily', wet: false, tint: 0xcfc8bc });
  box([H.min[0], 0, H.min[1]], [H.max[0], H.h, H.max[1]], hutMat, 'hut', 'concrete');
  box([H.min[0] - 0.05, H.h, H.min[1] - 0.05], [H.max[0] + 0.05, H.h + 0.08, H.max[1] + 0.05], coping, 'hut_roof', 'concrete', { collider: false });
  const doorMat = kit.surface({ texture: 'tex_steel_locker_grey', wet: false, tint: 0x9aa4ac });
  box([H.max[0], 0.02, H.door.z0], [H.max[0] + 0.03, H.door.h, H.door.z1], doorMat, 'hut_door', 'metal', { collider: false });
  const knob = new THREE.SphereGeometry(0.025, 10, 8);
  geos.push(knob);
  put(knob, kit.surface({ color: 0xb8bcc4, roughness: 0.35, metalness: 0.8 }), H.max[0] + 0.06, 1.0, H.door.z1 - 0.1);
  const lamp = wallSconce(kit, { pos: [H.max[0] + 0.01, 2.2, (H.door.z0 + H.door.z1) / 2], yaw: Math.PI / 2, color: 0xffc98e, intensity: 9, distance: 9, minOn: 0 });
  root.add(lamp.group);
  geos.push(...lamp.geos);
  practicals.push(...lamp.practicals);
  // Night: sodium lamps on the parapets (the roost and the open roof stay readable); off by day.
  for (const o of [
    { pos: [0.4, P.h + 0.45, hz - 0.02] as [number, number, number], yaw: Math.PI },
    { pos: [hx - 0.02, P.h + 0.45, -1.2] as [number, number, number], yaw: -Math.PI / 2 },
  ]) {
    const post = new THREE.BoxGeometry(0.04, 0.5, 0.04);
    geos.push(post);
    put(post, kit.surface({ color: 0x2a2f37, roughness: 0.5, metalness: 0.6 }), o.pos[0] - Math.sin(o.yaw) * 0.03, P.h + 0.25, o.pos[2] - Math.cos(o.yaw) * 0.03);
    const l = wallSconce(kit, { pos: o.pos, yaw: o.yaw, color: 0xffb468, intensity: 14, distance: 10, minOn: 0 });
    root.add(l.group);
    geos.push(...l.geos);
    practicals.push(...l.practicals);
  }

  // ---- The drying rack under a bed sheet (the cover).
  const Lr = L.laundry;
  const alu = kit.surface({ color: 0xb4bac2, roughness: 0.35, metalness: 0.75 });
  const tube = new THREE.CylinderGeometry(0.009, 0.009, 1, 8);
  geos.push(tube);
  const rod = (a: Vec3Tuple, b: Vec3Tuple): void => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const m = put(tube, alu, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.scale.set(1, va.distanceTo(vb), 1);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  };
  const rx0 = Lr.min[0] + 0.05;
  const rx1 = Lr.max[0] - 0.05;
  const rz0 = Lr.min[1] + 0.05;
  const rz1 = Lr.max[1] - 0.05;
  const ry = Lr.top - 0.02;
  for (const [x, z] of [
    [rx0, rz0],
    [rx1, rz0],
    [rx0, rz1],
    [rx1, rz1],
  ] as Array<[number, number]>) {
    rod([x, 0, z], [x, ry, z]);
    colliders.push(boxFromBounds([x - 0.012, 0, z - 0.012], [x + 0.012, ry, z + 0.012], { tag: 'rack_leg', surface: 'metal' }));
  }
  rod([rx0, ry, rz0], [rx1, ry, rz0]);
  rod([rx0, ry, rz1], [rx1, ry, rz1]);
  for (let i = 0; i <= 4; i++) {
    const x = rx0 + ((rx1 - rx0) * i) / 4;
    rod([x, ry, rz0], [x, ry, rz1]);
  }
  rod([rx0, 0.12, rz0], [rx0, 0.12, rz1]);
  rod([rx1, 0.12, rz0], [rx1, 0.12, rz1]);
  // The sheet: flat over the top, hanging down the long (north and south) sides to the hem, a soft sag between the bars.
  const sheetMat = kit.track(new THREE.MeshStandardMaterial({ map: kit.surface({ texture: 'tex_laundry_cloth', wet: false }).map, color: 0xf2efe8, roughness: 0.85, side: THREE.DoubleSide }));
  const sheetGeo = new THREE.BufferGeometry();
  {
    const nx = 30;
    const nv = 16;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    // The sheet is a little longer than the rack: its ends hang off the end rails and droop.
    const x0 = Lr.min[0] - 0.08;
    const x1 = Lr.max[0] + 0.08;
    const z0 = Lr.min[1];
    const z1 = Lr.max[1];
    const depth = z1 - z0;
    const drop = Lr.top - Lr.hem;
    const bars = (rx1 - rx0) / 4;
    // v runs from the south hem up, over the top, down to the north hem.
    const total = drop * 2 + depth;
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      const off = Math.max(0, rx0 - x, x - rx1);
      const endDroop = off * 0.9;
      // It sags between the cross bars.
      const sag = 0.014 * Math.abs(Math.sin((Math.PI * (Math.min(rx1, Math.max(rx0, x)) - rx0)) / bars));
      for (let j = 0; j <= nv; j++) {
        const s = (total * j) / nv;
        let y: number;
        let z: number;
        if (s < drop || s > drop + depth) {
          // A hanging side: flares out toward the hem, folds deepen down it, a wavy uneven hem.
          const south = s < drop;
          const f = south ? 1 - s / drop : (s - drop - depth) / drop;
          const fold = (0.006 + 0.03 * f) * Math.sin(i * 1.85 + (south ? 0 : 1.3)) + 0.012 * f * Math.sin(i * 0.7 + 2.1);
          y = Lr.top - f * drop + 0.03 * f * Math.sin(i * 0.95 + (south ? 0.4 : 2.0)) - endDroop * (1 - f * 0.5);
          z = south ? z0 - 0.012 - 0.05 * f - fold : z1 + 0.012 + 0.05 * f + fold;
        } else {
          const t = (s - drop) / depth;
          y = Lr.top + 0.004 - sag * Math.sin(Math.PI * t) - endDroop;
          z = z0 - 0.012 + (depth + 0.024) * t;
        }
        pos.push(x, y, z);
        uv.push((i / nx) * 1.7, (j / nv) * 1.2);
      }
    }
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nv; j++) {
        const a = i * (nv + 1) + j;
        const b = a + nv + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    sheetGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sheetGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    sheetGeo.setIndex(idx);
    sheetGeo.computeVertexNormals();
  }
  geos.push(sheetGeo);
  put(sheetGeo, sheetMat, 0, 0, 0);
  // Its top is solid enough to stand on (and is the overhead cover the crows test).
  colliders.push(boxFromBounds([Lr.min[0], Lr.top - 0.012, Lr.min[1]], [Lr.max[0], Lr.top + 0.006, Lr.max[1]], { tag: 'laundry_sheet', surface: 'cloth' }));
  // Pegs on the sheet's edge.
  const pegGeo = new THREE.BoxGeometry(0.012, 0.07, 0.02);
  geos.push(pegGeo);
  const pegMat = kit.surface({ color: 0x5ab0d8, roughness: 0.6 });
  for (const x of [1.1, 1.6, 2.1]) {
    put(pegGeo, pegMat, x, Lr.top - 0.01, Lr.min[1] - 0.02);
    put(pegGeo, pegMat, x + 0.1, Lr.top - 0.01, Lr.max[1] + 0.02);
  }

  // ---- The laundry pole along the north side with towels and a shirt.
  const Pl = L.pole;
  const steel = kit.surface({ color: 0x8a9098, roughness: 0.45, metalness: 0.7 });
  for (const x of [Pl.x0, Pl.x1]) {
    box([x - 0.03, 0, Pl.z - 0.03], [x + 0.03, Pl.y + 0.08, Pl.z + 0.03], steel, 'pole_stand', 'metal');
    box([x - 0.18, 0, Pl.z - 0.12], [x + 0.18, 0.05, Pl.z + 0.12], kit.surface({ texture: 'tex_concrete_soot', wet: false, tint: 0xb4aea6 }), 'pole_base', 'concrete');
  }
  const poleGeo = new THREE.CylinderGeometry(0.016, 0.016, Pl.x1 - Pl.x0 + 0.2, 10);
  geos.push(poleGeo);
  put(poleGeo, kit.surface({ color: 0xc6cbd2, roughness: 0.3, metalness: 0.8 }), (Pl.x0 + Pl.x1) / 2, Pl.y, Pl.z, 0, 0, Math.PI / 2);
  const towelMat = kit.track(new THREE.MeshStandardMaterial({ map: kit.surface({ texture: 'tex_towel_terry', wet: false }).map, color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide }));
  const shirtMat = kit.track(new THREE.MeshStandardMaterial({ map: kit.surface({ texture: 'tex_laundry_cloth', wet: false }).map, color: 0xa8c4dc, roughness: 0.85, side: THREE.DoubleSide }));
  const hang = (x: number, w: number, h: number, mat: THREE.Material): void => {
    const g = new THREE.PlaneGeometry(w, h, 6, 8);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.012 * Math.sin(p.getX(i) * 22 + p.getY(i) * 6));
    g.computeVertexNormals();
    geos.push(g);
    put(g, mat, x, Pl.y - h / 2 - 0.01, Pl.z);
    put(pegGeo, pegMat, x - w * 0.35, Pl.y + 0.01, Pl.z, 0, 0, 0, false);
    put(pegGeo, pegMat, x + w * 0.35, Pl.y + 0.01, Pl.z, 0, 0, 0, false);
  };
  hang(0.3, 0.45, 0.62, towelMat);
  hang(1.2, 0.6, 0.5, shirtMat);
  hang(2.2, 0.45, 0.62, towelMat);

  // ---- The air conditioner unit on its rails (a rat fits under), the pipes taped along the roof.
  const A = L.ac;
  const enamel = kit.surface({ color: 0xd9d4c8, roughness: 0.55, metalness: 0.1 });
  const railMat = kit.surface({ texture: 'tex_metal_rust', wet: false, tint: 0x9a9088 });
  for (const x of [A.min[0] + 0.06, A.max[0] - 0.06]) box([x - 0.03, 0, A.min[1] - 0.1], [x + 0.03, A.under, A.max[1] + 0.1], railMat, 'ac_rail', 'metal');
  box([A.min[0], A.under, A.min[1]], [A.max[0], A.top, A.max[1]], enamel, 'ac_unit', 'metal');
  // The fan grille on its south face: a dark disc behind a ring and bars, the blades.
  const fanC = new THREE.Vector3(A.min[0] + 0.3, (A.under + A.top) / 2, A.min[1] - 0.003);
  const dark = kit.surface({ color: 0x23262b, roughness: 0.7 });
  const disc = new THREE.CircleGeometry(0.2, 28);
  const ring = new THREE.TorusGeometry(0.2, 0.008, 6, 32);
  const bar = new THREE.BoxGeometry(0.4, 0.006, 0.006);
  const blade = new THREE.BoxGeometry(0.15, 0.05, 0.006);
  geos.push(disc, ring, bar, blade);
  put(disc, dark, fanC.x, fanC.y, fanC.z, 0, Math.PI, 0, false);
  put(ring, enamel, fanC.x, fanC.y, fanC.z - 0.004);
  for (let k = -3; k <= 3; k++) put(bar, kit.surface({ color: 0x3a3e44, roughness: 0.5, metalness: 0.5 }), fanC.x, fanC.y + k * 0.05, fanC.z - 0.008, 0, 0, 0, false);
  for (let k = 0; k < 3; k++) put(blade, kit.surface({ color: 0x4a4f56, roughness: 0.6 }), fanC.x + Math.cos((k * 2 * Math.PI) / 3) * 0.08, fanC.y + Math.sin((k * 2 * Math.PI) / 3) * 0.08, fanC.z + 0.02, 0, 0, (k * 2 * Math.PI) / 3, false);
  // The side vents and the pipes: two copper lines in cream tape, along the roof to the north parapet and up into it.
  const tape = kit.surface({ color: 0xe6dcc4, roughness: 0.8 });
  const pipeGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 10);
  geos.push(pipeGeo);
  const pipe = (a: Vec3Tuple, b: Vec3Tuple): void => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const m = put(pipeGeo, tape, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.scale.set(1, va.distanceTo(vb), 1);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  };
  const px = A.max[0] + 0.05;
  pipe([A.max[0] - 0.05, 0.4, A.max[1] - 0.08], [px, 0.4, A.max[1] - 0.08]);
  pipe([px, 0.4, A.max[1] - 0.08], [px, 0.025, A.max[1] - 0.08]);
  pipe([px, 0.025, A.max[1] - 0.08], [px, 0.025, hz - 0.03]);
  pipe([px, 0.025, hz - 0.03], [px, 0.6, hz - 0.03]);
  // The unit's lid: the perch (Karasu stands here).
  box([A.min[0] - 0.01, A.top, A.min[1] - 0.01], [A.max[0] + 0.01, A.top + 0.012, A.max[1] + 0.01], kit.surface({ color: 0xc9c3b6, roughness: 0.5, metalness: 0.15 }), 'ac_lid', 'metal');

  // ---- Karasu's perch: an upturned beer crate (a lattice of bars round its sides, the base on top).
  const C = L.crate;
  const crateMat = kit.surface({ texture: 'tex_plastic_crate', wet: false, tint: 0xf0c040 });
  box([C.min[0], C.h - 0.03, C.min[1]], [C.max[0], C.h, C.max[1]], crateMat, 'beer_crate', 'wood', { collider: false });
  for (const [a, b] of [
    [[C.min[0], 0, C.min[1]], [C.min[0] + 0.025, C.h - 0.03, C.max[1]]],
    [[C.max[0] - 0.025, 0, C.min[1]], [C.max[0], C.h - 0.03, C.max[1]]],
    [[C.min[0] + 0.025, 0, C.min[1]], [C.max[0] - 0.025, C.h - 0.03, C.min[1] + 0.025]],
    [[C.min[0] + 0.025, 0, C.max[1] - 0.025], [C.max[0] - 0.025, C.h - 0.03, C.max[1]]],
  ] as Array<[[number, number, number], [number, number, number]]>)
    box(a, b, crateMat, 'beer_crate', 'wood', { collider: false });
  // Hand holes and lattice slots on the long sides: dark recesses.
  const slot = new THREE.BoxGeometry(0.05, 0.035, 0.004);
  geos.push(slot);
  const slotMat = kit.surface({ color: 0x3a3020, roughness: 0.8 });
  for (const z of [C.min[1] - 0.001, C.max[1] + 0.001])
    for (let k = 0; k < 5; k++) for (const y of [0.07, 0.15]) put(slot, slotMat, C.min[0] + 0.06 + k * 0.083, y, z, 0, 0, 0, false);
  colliders.push(boxFromBounds([C.min[0], 0, C.min[1]], [C.max[0], C.h, C.max[1]], { tag: 'beer_crate', surface: 'wood' }));
  // Karasu's block: a cast concrete weight with a chamfered top edge line and a chipped corner.
  const Bk = L.block;
  const blockMat = kit.surface({ texture: 'tex_concrete_soot', wet: false, tint: 0xd2ccc2 });
  box([Bk.min[0], 0, Bk.min[1]], [Bk.max[0], Bk.h - 0.01, Bk.max[1]], blockMat, 'perch_block', 'concrete');
  box([Bk.min[0] + 0.01, Bk.h - 0.01, Bk.min[1] + 0.01], [Bk.max[0] - 0.01, Bk.h, Bk.max[1] - 0.01], blockMat, 'perch_block', 'concrete', { collider: false });
  colliders.push(boxFromBounds([Bk.min[0] + 0.01, Bk.h - 0.01, Bk.min[1] + 0.01], [Bk.max[0] - 0.01, Bk.h, Bk.max[1] - 0.01], { tag: 'perch_block', surface: 'concrete' }));

  // ---- Small things (the small detail rule): bottle caps, a bucket, a cracked pot, pegs, droppings and crow feathers,
  // Karasu's little stash of shiny things by the AC, butts, grime.
  const capGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.008, 14);
  const bucketGeo = new THREE.CylinderGeometry(0.13, 0.1, 0.26, 18, 1, true);
  const potGeo = new THREE.CylinderGeometry(0.1, 0.075, 0.18, 14);
  geos.push(capGeo, bucketGeo, potGeo);
  const capMat = kit.surface({ color: 0xc23028, roughness: 0.4, metalness: 0.6 });
  const capMat2 = kit.surface({ color: 0xc9a640, roughness: 0.4, metalness: 0.6 });
  for (const [x, z, k] of [
    [-1.2, -0.4, 0],
    [0.3, -2.4, 1],
    [2.9, 0.4, 0],
    [-0.6, 2.2, 1],
    [3.8, -3.2, 0],
    [-2.6, 1.9, 1],
  ] as Array<[number, number, number]>)
    put(capGeo, k ? capMat2 : capMat, x, 0.004, z);
  const bucketMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3f7fb0, roughness: 0.55, side: THREE.DoubleSide }));
  put(bucketGeo, bucketMat, 4.9, 0.13, -3.9);
  colliders.push({ shape: 'cylinder', pos: [4.9, 0.13, -3.9], halfHeight: 0.13, radius: 0.13, tag: 'bucket', surface: 'wood' });
  put(potGeo, kit.surface({ color: 0xa8603c, roughness: 0.85 }), 5.4, 0.09, 4.4);
  colliders.push({ shape: 'cylinder', pos: [5.4, 0.09, 4.4], halfHeight: 0.09, radius: 0.1, tag: 'pot', surface: 'concrete' });
  const decals = new DecalBatch(12, [-hx, -hz]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_bird_dropping_roof', -0.4, 0.4, 0.3, 0.4),
    d('decal_bird_dropping_roof', 1.9, 1.8, 1.9, 0.35),
    d('decal_bird_dropping_roof', -2.9, 1.7, 0.8, 0.3),
    d('decal_bird_dropping_roof', 3.4, -2.2, 2.6, 0.38),
    d('decal_crow_feathers', 0.9, 0.2, 1.1, 0.45),
    d('decal_crow_feathers', -1.8, -2.4, 2.4, 0.4),
    d('decal_crow_shiny_things', -0.62, 2.0, 0.4, 0.42),
    d('decal_cigarette_butts', -3.2, -2.5, 0.7, 0.4),
    d('decal_grime_smudge', 4.6, 3.6, 1.0, 1.0),
    d('decal_grime_smudge', -5.2, 0.6, 2.2, 0.9),
    d('decal_puddle_oil', 4.3, -1.4, 0.5, 0.6),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  const propKit = new PropKit();
  const avoid = [
    { min: [H.min[0], H.min[1]] as [number, number], max: [H.max[0] + 0.2, H.max[1]] as [number, number] },
    { min: [Lr.min[0] - 0.1, Lr.min[1] - 0.1] as [number, number], max: [Lr.max[0] + 0.1, Lr.max[1] + 0.1] as [number, number] },
    { min: [A.min[0] - 0.1, A.min[1] - 0.2] as [number, number], max: [L.block.max[0] + 0.5, hz] as [number, number] },
    { min: [C.min[0] - 0.1, C.min[1] - 0.1] as [number, number], max: [C.max[0] + 0.1, C.max[1] + 0.1] as [number, number] },
    // The middle stays open (the dive spot).
    { min: [-0.6, -0.2] as [number, number], max: [1.8, 1.9] as [number, number] },
  ];
  const scattered = splitScatter(scatter({ seed: 'crow_lab', area: { min: [-hx + 0.2, -hz + 0.2], max: [hx - 0.2, hz - 0.2] }, theme: 'street', y: 0.0035, density: 0.7, avoid }));
  const propBuilt = new PropBatch(propKit, { cell: 12, origin: [-hx, -hz] }).placeAll(scattered.props.filter((p) => !p.id.startsWith('can_'))).build();
  root.add(propBuilt.group);

  // ---- The city beyond the north parapet (the day or night skyline card).
  const backdropId = night ? 'backdrop_city_night' : 'backdrop_city_day';
  const bdTex = getTexture(backdropId);
  // The card fades out into the sky over its top third (a camera looking up at the crows never sees its edge).
  const fade = new Uint8Array(64 * 4);
  for (let i = 0; i < 64; i++) {
    const a = Math.round(255 * Math.min(1, Math.max(0, (0.97 - i / 63) / 0.32)));
    fade.set([a, a, a, 255], i * 4);
  }
  const fadeTex = new THREE.DataTexture(fade, 1, 64, THREE.RGBAFormat);
  fadeTex.needsUpdate = true;
  const bdMat = new THREE.MeshBasicMaterial({ map: bdTex, alphaMap: fadeTex, transparent: true, depthWrite: false, fog: false, toneMapped: true });
  // A ring of four copies round the roof, every other one mirrored so the seams meet (the skyline is not tileable).
  const bdR = 60;
  const bdH = (2 * Math.PI * bdR) / 4 / 1.5;
  const bdGeo = new THREE.CylinderGeometry(bdR, bdR, bdH, 96, 1, true);
  {
    const uv = bdGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i) * 4;
      const k = Math.floor(Math.min(3.9999, u));
      const f = u - k;
      uv.setX(i, k % 2 === 0 ? f : 1 - f);
    }
  }
  geos.push(bdGeo);
  bdMat.side = THREE.BackSide;
  const bd = new THREE.Mesh(bdGeo, bdMat);
  bd.position.set(0, -24 + bdH / 2, 0);
  bd.name = 'crow_lab_backdrop';
  bd.userData['reflectCard'] = false;
  root.add(bd);

  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const perch: Vec3Tuple = [(L.block.min[0] + L.block.max[0]) / 2, L.block.h, (L.block.min[1] + L.block.max[1]) / 2];
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(-2.6, 0, -1.6), yaw: Math.PI / 2 },
    open: { pos: v(0.6, 0, 1.0), yaw: 0 },
    open_far: { pos: v(3.4, 0, 2.2), yaw: 0 },
    under_laundry: { pos: v((Lr.min[0] + Lr.max[0]) / 2, 0, (Lr.min[1] + Lr.max[1]) / 2), yaw: Math.PI / 2 },
    laundry_east: { pos: v(Lr.max[0] + 0.45, 0, (Lr.min[1] + Lr.max[1]) / 2), yaw: -Math.PI / 2 },
    under_ac: { pos: v((A.min[0] + A.max[0]) / 2, 0, (A.min[1] + A.max[1]) / 2), yaw: Math.PI },
    karasu_perch: { pos: v(perch[0], perch[1], perch[2]), yaw: Math.PI + 0.3 },
    karasu_view: { pos: v(perch[0] + 0.45, 0, perch[2] - 1.05), yaw: -0.4 },
    crow_circle: v(...L.circle),
    roost_a: { pos: v(1.6, P.h + P.coping, hz + P.t / 2), yaw: Math.PI },
    roost_b: { pos: v(-0.8, P.h + P.coping, hz + P.t / 2), yaw: Math.PI },
    roost_c: { pos: v(hx + P.t / 2, P.h + P.coping, 1.4), yaw: -Math.PI / 2 },
  };
  const actors: ActorSpawn[] = [
    { kind: 'crow', id: 'crow_a', circle: { at: 'crow_circle', radius: 4, height: 7.6, dir: 1, phaseDeg: 200 }, roost: 'roost_a' },
    { kind: 'crow', id: 'karasu', look: 'karasu', npc: { at: 'karasu_perch' } },
  ];

  return {
    id: 'crow_lab',
    root,
    colliders,
    navSources: [],
    anchors,
    actors,
    cameraPoses: {
      overview: { pos: [0.4, 4.2, -6.2], target: [0.4, 0.4, 0.8] },
      sky: { pos: [0.6, 0.18, -3.6], target: [0.6, 4.5, 1.0] },
      karasu: { pos: [perch[0] + 0.5, 0.22, perch[2] - 1.15], target: [perch[0], perch[1] + 0.16, perch[2]] },
    },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 7, follow: true },
    groundY: 0,
    rim: { color: 0xb4bccb, scale: 0.8 },
    ...(night ? { exposureBoost: 1.3 } : {}),
    dispose: () => {
      for (const g of geos) g.dispose();
      bdMat.dispose();
      fadeTex.dispose();
      releaseTexture(backdropId);
      kit.dispose();
      propKit.dispose();
      propBuilt.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const crowLab: RegionModule = {
  id: 'crow_lab',
  build: (ctx, variant) => build(ctx, variant),
};
