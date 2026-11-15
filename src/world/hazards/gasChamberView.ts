import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { chamberLamp, chamberLampFace, gasCycleAt, gasDensity, gasLampLevel, hash01, type GasChamberSpec } from '../../systems/gasCycle';
import { buildResidueStains, type ResidueSpot } from '../prefabs/residue';

/**
 * P6-014: what the runtime draws for each gas cycle chamber besides its haze (`HazardView` draws the cloud): the red warning
 * lamp (a steel base, a wire cage, a red lens whose emissive follows `gasLampLevel`, and a small red point light that is
 * RENDER ONLY: `noLight` so the light gem and the stealth never read it, `bakeSkip` so the bake never bounces it; it is built
 * with the region at intensity 0 so the warm up compiles it, never added or hidden later) and the pale residue stains on the
 * chamber's floor (`decal_gas_residue_floor`, procedural until the art arrives). The region draws the chamber itself.
 */
export const GAS_LAMP = {
  /** The lens colour (display) and its emissive at full. */
  color: 0xff140a,
  emissive: 1.3,
  /** The lens when off: a dark red glass. */
  off: 0x3a0c08,
  /** The render only light at full (cd), its reach (m) and decay. */
  cd: 2.6,
  distance: 2.4,
  decay: 1.8,
  /** The residue film's tint in a chamber (duller than the den's: the pale film read as light pools on dark steel). */
  residueTint: 0x8c8a66,
  /** The film sits this far over the chamber's floor (over a floor plate a few mm thick). */
  residueLift: 0.004,
  /** Where the light sits from the lens: `out` m along its face and `down` m under it (a point light within 0.2 m of a prop burns it). */
  out: 0.4,
  down: 0.35,
} as const;

interface LampParts {
  id: string;
  lens: THREE.MeshStandardMaterial;
  light: THREE.PointLight;
  level: number;
}

/** Residue spots in a chamber, seeded from its id: blotches along the floor, out of the mouths. */
export function chamberResidue(c: GasChamberSpec): ResidueSpot[] {
  const n = c.residue ?? 3;
  const lx = c.max[0] - c.min[0];
  const lz = c.max[2] - c.min[2];
  const alongX = lx >= lz;
  const len = alongX ? lx : lz;
  const wid = alongX ? lz : lx;
  const out: ResidueSpot[] = [];
  for (let i = 0; i < n; i++) {
    const h1 = hash01(`${c.id}:r${i}:a`);
    const h2 = hash01(`${c.id}:r${i}:b`);
    const h3 = hash01(`${c.id}:r${i}:c`);
    const a = (i + 0.25 + 0.5 * h1) / n;
    const along = (alongX ? c.min[0] : c.min[2]) + len * (0.12 + 0.76 * a);
    const across = (alongX ? c.min[2] : c.min[0]) + wid * (0.3 + 0.4 * h2);
    const size = Math.min(wid * 0.75, 0.45 + 0.3 * h3);
    out.push({ x: alongX ? along : across, z: alongX ? across : along, size, yaw: h3 * Math.PI * 2, stretch: 1.2 + 0.6 * h1 });
  }
  return out;
}

export class GasChamberView {
  readonly root = new THREE.Group();
  /** The lamps' render only lights (the haze reads them as it reads the region's). */
  readonly lights: THREE.PointLight[] = [];
  private readonly lamps: LampParts[] = [];
  private readonly own: Array<{ dispose(): void }> = [];
  private readonly chambers: readonly GasChamberSpec[];

  constructor(parent: THREE.Object3D, chambers: readonly GasChamberSpec[]) {
    this.chambers = chambers;
    this.root.name = 'gas_chambers';
    if (chambers.length === 0) {
      parent.add(this.root);
      return;
    }
    // A 10 cm warning beacon (real size): a steel base, a red dome, a ring and a wire cage.
    const baseG = new THREE.CylinderGeometry(0.052, 0.058, 0.026, 18);
    const lensG = new THREE.SphereGeometry(0.044, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const cageG = new THREE.TorusGeometry(0.048, 0.0026, 5, 18, Math.PI);
    const ringG = new THREE.TorusGeometry(0.048, 0.003, 5, 22);
    const steel = new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.45, metalness: 0.75 });
    this.own.push(baseG, lensG, cageG, ringG, steel);
    for (const c of chambers) {
      const p = chamberLamp(c);
      const g = new THREE.Group();
      g.name = `gas_lamp_${c.id}`;
      g.position.set(p[0], p[1], p[2]);
      // The lamp is built pointing up (+y) and turned to face `lampFace`.
      const f = chamberLampFace(c);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(f[0], f[1], f[2]).normalize());
      const base = new THREE.Mesh(baseG, steel);
      base.position.y = -0.013;
      const lens = new THREE.MeshStandardMaterial({ color: GAS_LAMP.off, emissive: GAS_LAMP.color, emissiveIntensity: 0, roughness: 0.25, metalness: 0, transparent: false });
      this.own.push(lens);
      const dome = new THREE.Mesh(lensG, lens);
      const ring = new THREE.Mesh(ringG, steel);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.002;
      // The wire cage: two half hoops crossed over the dome.
      const hoopA = new THREE.Mesh(cageG, steel);
      const hoopB = new THREE.Mesh(cageG, steel);
      hoopB.rotation.y = Math.PI / 2;
      for (const m of [base, dome, ring, hoopA, hoopB]) {
        m.castShadow = false;
        m.receiveShadow = true;
      }
      const light = new THREE.PointLight(GAS_LAMP.color, 0, c.lampReach ?? GAS_LAMP.distance, GAS_LAMP.decay);
      light.name = `gas_lamp_light_${c.id}`;
      // Out in front of the lens and under it, in the world (not turned with the lamp): the lintel it hangs on never burns.
      light.position.set(p[0] + f[0] * GAS_LAMP.out, p[1] + f[1] * GAS_LAMP.out - GAS_LAMP.down, p[2] + f[2] * GAS_LAMP.out);
      light.castShadow = false;
      light.userData['noLight'] = true;
      light.userData['bakeSkip'] = true;
      // Built after the region's bake hash (`HazardView` joins the root at the load): never part of it.
      light.userData['noBakeHash'] = true;
      g.add(base, dome, ring, hoopA, hoopB);
      this.root.add(g, light);
      this.lights.push(light);
      this.lamps.push({ id: c.id, lens, light, level: 0 });
      // The residue on the chamber's floor.
      const spots = chamberResidue(c);
      if (spots.length > 0) {
        const r = buildResidueStains(spots, { name: `gas_residue_${c.id}`, origin: [c.min[0], c.min[2]], y: c.min[1] + GAS_LAMP.residueLift, tint: GAS_LAMP.residueTint, opacity: 0.42 });
        this.root.add(r.object);
        this.own.push(r);
      }
    }
    parent.add(this.root);
  }

  /** Per frame: the lamps follow the chambers' phases on the region clock. */
  update(clock: number, on: boolean): void {
    for (let i = 0; i < this.lamps.length; i++) {
      const L = this.lamps[i] as LampParts;
      const c = this.chambers[i] as GasChamberSpec;
      const k = on ? gasLampLevel(gasCycleAt(c, clock)) : 0;
      L.level = k;
      L.lens.emissiveIntensity = GAS_LAMP.emissive * k;
      L.light.intensity = GAS_LAMP.cd * k;
    }
  }

  /** Debug: each chamber's lamp level and density now. */
  describe(clock: number): Array<{ id: string; lamp: number; light: number; density: number; pos: Vec3Tuple }> {
    return this.lamps.map((L, i) => {
      const c = this.chambers[i] as GasChamberSpec;
      return { id: L.id, lamp: Math.round(L.level * 1000) / 1000, light: Math.round(L.light.intensity * 1000) / 1000, density: Math.round(gasDensity(gasCycleAt(c, clock)) * 1000) / 1000, pos: chamberLamp(c) };
    });
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const o of this.own) o.dispose();
  }
}
