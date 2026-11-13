import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import type { SurfaceKit } from '../../prefabs/geom';
import { FLOOD_VAN } from './layout';

/**
 * P4-033: the dogcatcher's van of M28's flood scene, thirty years ago: a boxy cab over light van in two tones (a cream body
 * over an olive skirt), round headlights in a chrome grille, chrome bumpers, a sliding side door, and bars over the back
 * windows (the cage it carries animals in). No lettering: text goes through the signage system only. Built once with the
 * past night alley (hidden until the scene stages it, `floodNight.ts`): its own group, never a bake occluder (it moves).
 *
 * Local frame: +z forward (the nose at z = length / 2), x the van's left, y up from the road; the origin under its middle.
 */
export interface FloodVanModel {
  group: THREE.Group;
  /** Headlights and tail lights (0..1 each). */
  setLamps(head: number, tail: number): void;
  /** The wipers' sweep: 0 parked along the screen's foot, 1 at the top of the sweep. */
  setWipers(u: number): void;
  /** Rolls the wheels by this many metres travelled. */
  roll(metres: number): void;
  /** Local points of the lamps (the glare sources ride on them). */
  readonly headAt: Vec3Tuple;
  /** The two tail lights (left, right). */
  readonly tailAt: readonly [Vec3Tuple, Vec3Tuple];
}

export const VAN_WHEEL_R = 0.29;

export function buildFloodVan(kit: SurfaceKit, geos: THREE.BufferGeometry[]): FloodVanModel {
  const V = FLOOD_VAN;
  const group = new THREE.Group();
  group.name = 'm28_dogcatcher_van';
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: Vec3Tuple, rot?: Vec3Tuple, cast = true, parent: THREE.Object3D = group): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (rot) m.rotation.set(...rot);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const zF = V.length / 2;
  const zR = -V.length / 2;
  const hw = V.width / 2;
  // Under the sepia a pale cream reads as the body and the olive skirt as its darker half (two tones a city van had).
  const cream = kit.surface({ color: 0xd9d0b4, roughness: 0.38, metalness: 0.1 });
  const olive = kit.surface({ color: 0x59603f, roughness: 0.45, metalness: 0.1 });
  const grey = kit.surface({ color: 0x34362f, roughness: 0.7, metalness: 0.1 });
  const chrome = kit.surface({ color: 0xc8c6be, roughness: 0.25, metalness: 0.8 });
  const rubber = kit.surface({ color: 0x141518, roughness: 0.9, wet: false });
  const plate = kit.surface({ color: 0xe6e0cc, roughness: 0.6, wet: false });
  const glass = kit.track(new THREE.MeshStandardMaterial({ color: 0x14181e, roughness: 0.1, metalness: 0.6 }));
  const SCREEN = { z0: zF - 0.6, y0: V.height, z1: zF - 0.1, y1: 1.24 } as const;
  const SKIRT = 0.98;
  // The body: the side profile in (z, y), extruded across the width; the olive skirt the same profile cut at the belt line,
  // 6 mm proud of the cream so the two tones never fight.
  const extrude = (pts: Array<[number, number]>, w: number, mat: THREE.Material): void => {
    const sh = new THREE.Shape();
    sh.moveTo(pts[0]![0], pts[0]![1]);
    for (const [z, y] of pts.slice(1)) sh.lineTo(z, y);
    sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2, curveSegments: 4 });
    geo.rotateY(-Math.PI / 2);
    geo.translate(w / 2, 0, 0);
    geo.computeVertexNormals();
    add(geo, mat, [0, 0, 0]);
  };
  extrude([[zR, 0.28], [zR, V.height - 0.06], [zR + 0.06, V.height], [SCREEN.z0, SCREEN.y0], [SCREEN.z1, SCREEN.y1], [zF, 1.1], [zF, 0.3], [zF - 0.06, 0.26]], V.width - 0.05, cream);
  extrude([[zR - 0.006, 0.27], [zR - 0.006, SKIRT], [zF + 0.006, SKIRT], [zF + 0.006, 0.29], [zF - 0.06, 0.25]], V.width - 0.038, olive);
  // A chrome belt strip where the tones meet.
  for (const s of [1, -1]) add(new THREE.BoxGeometry(0.008, 0.02, V.length - 0.08), chrome, [s * (hw - 0.002), SKIRT + 0.01, 0], undefined, false);
  // Glass: the screen, the cab doors' windows, the sliding door's and the body's side windows, the back doors' windows.
  {
    const dz = SCREEN.z1 - SCREEN.z0;
    const dy = SCREEN.y0 - SCREEN.y1;
    const len = Math.hypot(dz, dy);
    const phi = -Math.atan2(dz, dy);
    const n: Vec3Tuple = [0, -Math.sin(phi), Math.cos(phi)];
    add(new THREE.PlaneGeometry(V.width - 0.22, len - 0.12), glass, [0, (SCREEN.y0 + SCREEN.y1) / 2 + n[1] * 0.026, (SCREEN.z0 + SCREEN.z1) / 2 + n[2] * 0.026], [phi, 0, 0], false);
  }
  const bars = kit.surface({ color: 0x2a2b26, roughness: 0.5, metalness: 0.6 });
  for (const s of [1, -1]) {
    const x = s * (hw + 0.002);
    const ry = (s * Math.PI) / 2;
    add(new THREE.PlaneGeometry(0.6, 0.5), glass, [x, 1.52, zF - 0.82], [0, ry, 0], false);
    add(new THREE.PlaneGeometry(0.95, 0.46), glass, [x, 1.5, 0.1], [0, ry, 0], false);
    add(new THREE.PlaneGeometry(0.85, 0.46), glass, [x, 1.5, -1.25], [0, ry, 0], false);
    // The cage: bars over the back side window (inside the van: animals go in the back).
    for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(0.008, 0.46, 0.012), bars, [s * (hw + 0.006), 1.5, -1.63 + k * 0.152], undefined, false);
    // Door seams (cab door, the sliding door's front and back), the sliding door's rail and handles.
    for (const z of [zF - 1.2, zF - 1.32, -0.62]) add(new THREE.BoxGeometry(0.006, 1.18, 0.01), grey, [s * (hw + 0.005), 0.86, z], undefined, false);
    add(new THREE.BoxGeometry(0.006, 0.012, 1.5), grey, [s * (hw + 0.006), 1.28, -0.2], undefined, false);
    add(new THREE.BoxGeometry(0.02, 0.025, 0.13), chrome, [s * (hw + 0.014), 1.08, zF - 1.08], undefined, false);
    add(new THREE.BoxGeometry(0.02, 0.025, 0.13), chrome, [s * (hw + 0.014), 1.08, -0.5], undefined, false);
    // A round mirror on a stalk at the cab's front corner.
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 14), chrome, [s * (hw + 0.15), 1.5, zF - 0.18], [0, 0, Math.PI / 2]);
    add(new THREE.BoxGeometry(0.15, 0.015, 0.015), chrome, [s * (hw + 0.075), 1.42, zF - 0.18], [0, 0, s * 0.5], false);
  }
  // The back: two doors' windows with the cage's bars over them, a step bumper.
  for (const s of [1, -1]) {
    add(new THREE.PlaneGeometry(0.62, 0.48), glass, [s * 0.38, 1.5, zR - 0.028], [0, Math.PI, 0], false);
    for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.012, 0.48, 0.008), bars, [s * (0.17 + k * 0.14), 1.5, zR - 0.034], undefined, false);
  }
  add(new THREE.BoxGeometry(0.008, 1.5, 0.008), grey, [0, 1.05, zR - 0.03], undefined, false);
  // P7-213: exhaust soot streaked up the cream body's rear corner on the alley side (decal_van_soot, over the tail pipe).
  add(new THREE.PlaneGeometry(0.62, 0.62), kit.decal('decal_van_soot'), [-(hw + 0.03), 0.92, zR + 0.42], [0, -Math.PI / 2, 0], false);
  // Bumpers (chrome), the grille with round headlights, amber signals, plates.
  add(new THREE.BoxGeometry(V.width + 0.06, 0.13, 0.1), chrome, [0, 0.38, zF + 0.04]);
  add(new THREE.BoxGeometry(V.width + 0.06, 0.13, 0.1), chrome, [0, 0.38, zR - 0.04]);
  add(new THREE.BoxGeometry(1.0, 0.2, 0.012), chrome, [0, 0.7, zF + 0.032], undefined, false);
  for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.96, 0.012, 0.01), grey, [0, 0.63 + k * 0.045, zF + 0.04], undefined, false);
  add(new THREE.BoxGeometry(0.33, 0.16, 0.012), plate, [0, 0.38, zF + 0.096], undefined, false);
  add(new THREE.BoxGeometry(0.33, 0.16, 0.012), plate, [0, 0.62, zR - 0.03], undefined, false);
  // Wheels in dark arches (kept so they can roll as it pulls away).
  const wheels: THREE.Object3D[] = [];
  for (const z of [zR + 0.78, zF - 0.66]) {
    for (const s of [1, -1]) {
      const w = new THREE.Group();
      w.position.set(s * (hw - 0.11), VAN_WHEEL_R, z);
      group.add(w);
      add(new THREE.CylinderGeometry(VAN_WHEEL_R, VAN_WHEEL_R, 0.19, 18), rubber, [0, 0, 0], [0, 0, Math.PI / 2], true, w);
      add(new THREE.CylinderGeometry(0.15, 0.15, 0.2, 12), chrome, [s * 0.006, 0, 0], [0, 0, Math.PI / 2], false, w);
      // Hub nuts: the roll shows.
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        add(new THREE.BoxGeometry(0.02, 0.03, 0.03), grey, [s * 0.105, Math.sin(a) * 0.08, Math.cos(a) * 0.08], undefined, false, w);
      }
      wheels.push(w);
      add(new THREE.BoxGeometry(0.03, 0.06, 0.76), grey, [s * (hw + 0.004), 0.6, z], undefined, false);
    }
  }
  // The roof: a small amber dome lamp over the cab (a city van's; off) and two rails.
  add(new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), kit.surface({ color: 0xb87a2a, roughness: 0.3 }), [0, V.height + 0.01, zF - 0.85]);
  for (const s of [1, -1]) add(new THREE.BoxGeometry(0.03, 0.04, V.length - 1.3), grey, [s * (hw - 0.12), V.height + 0.02, -0.4], undefined, false);
  // The lamps: round headlights (on while it stands with the engine running), tail lights (red, on when it drives).
  const headMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a2a26, emissive: 0xfff0d2, emissiveIntensity: 0, roughness: 0.25 }));
  const tailMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a0a08, emissive: 0xff2a14, emissiveIntensity: 0, roughness: 0.4 }));
  const amber = kit.surface({ color: 0xd08a2a, roughness: 0.35 });
  for (const s of [1, -1]) {
    add(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 16), chrome, [s * (hw - 0.25), 0.7, zF + 0.03], [Math.PI / 2, 0, 0], false);
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 16), headMat, [s * (hw - 0.25), 0.7, zF + 0.05], [Math.PI / 2, 0, 0], false);
    add(new THREE.BoxGeometry(0.12, 0.06, 0.02), amber, [s * (hw - 0.08), 0.5, zF + 0.03], undefined, false);
    add(new THREE.BoxGeometry(0.14, 0.3, 0.02), tailMat, [s * (hw - 0.1), 0.86, zR - 0.03], undefined, false);
  }
  // Wipers at the screen's foot (they sweep while it stands with the engine running).
  const wipers: THREE.Object3D[] = [];
  for (const s of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s > 0 ? -0.05 : -0.68, SCREEN.y1 + 0.03, SCREEN.z1 + 0.035);
    // Lie on the screen's slope.
    pivot.rotation.x = -Math.atan2(SCREEN.z1 - SCREEN.z0, SCREEN.y0 - SCREEN.y1);
    group.add(pivot);
    add(new THREE.BoxGeometry(0.012, 0.6, 0.012), grey, [0, 0.3, 0], undefined, false, pivot);
    wipers.push(pivot);
  }
  return {
    group,
    headAt: [0, 0.7, zF + 0.07],
    tailAt: [
      [hw - 0.1, 0.86, zR - 0.05],
      [-(hw - 0.1), 0.86, zR - 0.05],
    ],
    setLamps(head, tail) {
      headMat.emissiveIntensity = 3.5 * head;
      tailMat.emissiveIntensity = 4 * tail;
    },
    setWipers(u) {
      // Both blades parallel: parked pointing to the van's left along the screen's foot, swept up toward upright.
      for (const w of wipers) w.rotation.z = -1.45 + 1.15 * Math.max(0, Math.min(1, u));
    },
    roll(metres) {
      for (const w of wheels) w.rotation.x += metres / VAN_WHEEL_R;
    },
  };
}
