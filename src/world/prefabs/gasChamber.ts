import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Vec3Tuple } from '../../core/events';
import type { GasChamberSpec } from '../../systems/gasCycle';
import { tileForMaterial, tiledBox, type SurfaceKit } from './geom';

/**
 * P6-015: the Kujo fumigation chamber's tunnel (moved here from gas_cycle_lab, P6-014, so the lab and kujo_facility draw the same
 * thing): a steel frame, frosted wire glass sides, a steel roof with two gas nozzles and a supply pipe, a grating floor plate
 * and hazard stripe aprons at both mouths. Each chamber is a box along x (open mouths at its min and max x). The gas, the
 * lamps and the residue are the runtime's (`BuiltRegion.gasChambers`, `HazardView`); this draws the tunnel and adds its
 * colliders (the side walls, the roof, the lintels).
 */
export const GAS_FRAME = { post: 0.045, kick: 0.08, glass: 0.012, roof: 0.03, lintel: 0.1 } as const;
/** Hazard stripe aprons in front of each mouth (m along the chamber's axis). */
export const GAS_APRON = 0.45;

export interface GasChamberBox {
  id: string;
  min: Vec3Tuple;
  max: Vec3Tuple;
}

/** The chambers as gas cycle specs (seeded offsets; nozzles over the middle of each half; the lamp on the min x lintel). */
export function gasChamberSpecs(chambers: readonly GasChamberBox[]): GasChamberSpec[] {
  return chambers.map((c) => {
    const len = c.max[0] - c.min[0];
    const z = (c.min[2] + c.max[2]) / 2;
    return {
      id: c.id,
      min: [...c.min] as Vec3Tuple,
      max: [...c.max] as Vec3Tuple,
      lamp: [c.min[0] - GAS_FRAME.post / 2 - 0.004, c.max[1] - GAS_FRAME.lintel / 2, z] as Vec3Tuple,
      lampFace: [-1, 0, 0] as Vec3Tuple,
      vents: [
        [c.min[0] + len * 0.25, c.max[1], z],
        [c.min[0] + len * 0.75, c.max[1], z],
      ] as Vec3Tuple[],
      residue: Math.max(2, Math.round(len / 1.3)),
    };
  });
}

export interface GasChamberLook {
  /** The glass: a plain cool tint (the lab) or the frosted wire glass texture (the facility). */
  frosted?: boolean;
  /** Shadow casting of the frame parts (default true). */
  cast?: boolean;
}

/** Draws the tunnels under `root` with `kit`'s materials and pushes their colliders. Returns the geometries to dispose. */
export function buildGasChambers(root: THREE.Object3D, kit: SurfaceKit, colliders: ColliderDesc[], chambers: readonly GasChamberBox[], look: GasChamberLook = {}): THREE.BufferGeometry[] {
  const geos: THREE.BufferGeometry[] = [];
  const castAll = look.cast ?? true;
  const box = (min: Vec3Tuple, max: Vec3Tuple, mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { collider?: boolean } = {}): THREE.Mesh => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface }));
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = castAll;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };
  const steel = kit.surface({ texture: 'tex_steel_brushed', wet: false, tint: 0xb8c0c6 });
  const darkSteel = kit.surface({ color: 0x3a4046, roughness: 0.5, metalness: 0.7 });
  const grating = kit.surface({ texture: 'tex_floor_grating_metal', wet: false, tint: 0x9aa0a4 });
  const stripes = kit.surface({ texture: 'tex_hazard_stripe_floor', wet: false });
  let glass: THREE.MeshStandardMaterial;
  if (look.frosted) {
    glass = kit.surface({ texture: 'tex_glass_frosted_panel', wet: false, tint: 0xd4e2e6 });
    glass.transparent = true;
    glass.opacity = 0.42;
    glass.depthWrite = false;
    glass.side = THREE.DoubleSide;
    glass.userData['tileMeters'] = 0.6;
  } else {
    glass = kit.track(new THREE.MeshStandardMaterial({ color: 0xc4d4da, roughness: 0.3, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }));
  }
  glass.userData['noOccluderDither'] = true;
  const wire = kit.surface({ color: 0x5c6468, roughness: 0.5, metalness: 0.6 });
  const nozzleMat = kit.surface({ color: 0x8c9296, roughness: 0.35, metalness: 0.8 });
  const F = GAS_FRAME;
  const nozzleG = new THREE.CylinderGeometry(0.018, 0.026, 0.05, 12);
  const nozzleCapG = new THREE.CylinderGeometry(0.03, 0.03, 0.008, 12);
  const boltG = new THREE.CylinderGeometry(0.006, 0.006, 0.006, 6);
  const wireG = new THREE.BoxGeometry(1, 0.0018, 0.0018);
  geos.push(nozzleG, nozzleCapG, boltG, wireG);
  for (const c of chambers) {
    const [x0, y0, z0] = c.min;
    const [x1, y1, z1] = c.max;
    // The grating floor plate inside (visual only, 3 mm up: the room floor is the collider).
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), grating);
    geos.push(plate.geometry);
    plate.rotation.x = -Math.PI / 2;
    plate.position.set((x0 + x1) / 2, y0 + 0.003, (z0 + z1) / 2);
    plate.receiveShadow = true;
    root.add(plate);
    // Hazard stripe aprons in front of each mouth.
    for (const [a, b] of [[x0 - GAS_APRON, x0], [x1, x1 + GAS_APRON]] as Array<[number, number]>) {
      const ap = new THREE.Mesh(new THREE.PlaneGeometry(b - a, z1 - z0 + 2 * F.post), stripes);
      geos.push(ap.geometry);
      ap.rotation.x = -Math.PI / 2;
      ap.position.set((a + b) / 2, y0 + 0.002, (z0 + z1) / 2);
      ap.receiveShadow = true;
      root.add(ap);
    }
    // Side walls (one collider each), each a steel kick plate, glass panes between posts, a top rail.
    for (const [za, zb] of [[z0 - F.glass - F.post, z0], [z1, z1 + F.glass + F.post]] as Array<[number, number]>) {
      colliders.push(boxFromBounds([x0, y0, za], [x1, y1, zb], { tag: `${c.id}_side`, surface: 'metal' }));
      const zm = (za + zb) / 2;
      box([x0, y0, zm - F.glass], [x1, y0 + F.kick, zm + F.glass], darkSteel, `${c.id}_kick`, 'metal', { collider: false });
      box([x0, y1 - 0.03, za], [x1, y1, zb], steel, `${c.id}_rail`, 'metal', { collider: false });
      const paneW = x1 - x0;
      const paneH = y1 - 0.03 - (y0 + F.kick);
      const paneG = new THREE.PlaneGeometry(paneW, paneH);
      if (look.frosted) {
        const uv = paneG.getAttribute('uv') as THREE.BufferAttribute;
        const t = tileForMaterial(glass);
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * paneW) / t, (uv.getY(i) * paneH) / t);
      }
      const pane = new THREE.Mesh(paneG, glass);
      geos.push(pane.geometry);
      pane.position.set((x0 + x1) / 2, (y0 + F.kick + y1 - 0.03) / 2, zm);
      pane.renderOrder = 1;
      root.add(pane);
      // The wire in the glass: a coarse grid of thin dark wires (wired safety glass).
      const nX = Math.round((x1 - x0) / 0.1);
      for (let k = 1; k < 7; k++) {
        const w = new THREE.Mesh(wireG, wire);
        w.scale.x = x1 - x0;
        w.position.set((x0 + x1) / 2, y0 + F.kick + (k * (y1 - 0.03 - y0 - F.kick)) / 7, zm);
        root.add(w);
      }
      for (let k = 1; k < nX; k += 3) {
        const w = new THREE.Mesh(wireG, wire);
        w.scale.x = y1 - 0.03 - y0 - F.kick;
        w.rotation.z = Math.PI / 2;
        w.position.set(x0 + k * 0.1, (y0 + F.kick + y1 - 0.03) / 2, zm);
        root.add(w);
      }
      // Posts every metre or so, with a bolt at each foot.
      const n = Math.max(1, Math.round((x1 - x0) / 1.0));
      for (let k = 0; k <= n; k++) {
        const x = x0 + ((x1 - x0) * k) / n;
        const px0 = Math.max(x0 - F.post / 2, x - F.post / 2);
        box([k === 0 ? x0 - F.post : k === n ? x1 : px0, y0, za], [k === 0 ? x0 : k === n ? x1 + F.post : px0 + F.post, y1, zb], darkSteel, `${c.id}_post`, 'metal', { collider: false });
        for (const dz of [-0.035, 0.035]) {
          const b = new THREE.Mesh(boltG, nozzleMat);
          b.position.set(x, y0 + 0.003, zm + dz * (zm < (z0 + z1) / 2 ? -1 : 1));
          root.add(b);
        }
      }
    }
    // The roof (a steel sheet) and the lintels over each mouth (the west one carries the red lamp).
    box([x0 - F.post, y1, z0 - F.glass - F.post], [x1 + F.post, y1 + F.roof, z1 + F.glass + F.post], steel, `${c.id}_roof`, 'metal');
    box([x0 - F.post, y1 - F.lintel, z0], [x0, y1, z1], darkSteel, `${c.id}_lintel_w`, 'metal');
    box([x1, y1 - F.lintel, z0], [x1 + F.post, y1, z1], darkSteel, `${c.id}_lintel_e`, 'metal');
    // Gas nozzles under the roof (pointing down), over the middle of each half.
    const len = x1 - x0;
    for (const f of [0.25, 0.75]) {
      const nz = new THREE.Mesh(nozzleG, nozzleMat);
      nz.position.set(x0 + len * f, y1 - 0.025, (z0 + z1) / 2);
      const cap = new THREE.Mesh(nozzleCapG, darkSteel);
      cap.position.set(x0 + len * f, y1 - 0.004, (z0 + z1) / 2);
      root.add(nz, cap);
    }
    // A supply pipe along the roof top to the nozzles.
    const pipeG = new THREE.CylinderGeometry(0.016, 0.016, len * 0.6, 10);
    geos.push(pipeG);
    const pipe = new THREE.Mesh(pipeG, nozzleMat);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set((x0 + x1) / 2, y1 + F.roof + 0.016, (z0 + z1) / 2);
    pipe.castShadow = castAll;
    root.add(pipe);
  }
  return geos;
}
