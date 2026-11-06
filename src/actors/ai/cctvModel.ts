import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { CCTV, type CableLayout } from './cctv';

/**
 * P3-010: the drawn CCTV camera, low poly and built in code (STYLE_BIBLE "Shapes and materials": chunky, simple shapes, small
 * details). A wall plate with two screws, an arm out to a ball joint, and under it the pan head: an off white bullet housing
 * with a sun hood, a black lens bezel with dark glass and a small red LED by the lens. The cable leaves the plate, runs down
 * the wall, along the foot of the wall and into a grey junction box. Cut, the middle of the floor run goes and two copper ends
 * show. Real size: the housing is 19 cm long, the cable 1.2 cm thick.
 *
 * The group sits at the pan joint (the camera's position) with yaw 0 facing +z: `pan.rotation.y` is the base heading plus the
 * pan offset, set by the actor each frame. Materials are made per camera (the LED's emissive changes).
 */
export interface CctvModel {
  readonly object: THREE.Group;
  readonly pan: THREE.Group;
  readonly led: THREE.Mesh;
  setLed(level: number): void;
  setCut(cut: boolean): void;
  /** P6-018: the sprinklers' fog on the lens glass. */
  setFogged(on: boolean): void;
  /** Debug: triangles and draw calls. */
  stats(): { triangles: number; meshes: number };
  dispose(): void;
}

const LED_ON = new THREE.Color(0xff0a04);

export function buildCctvModel(lens: Vec3Tuple, baseYaw: number, cable: CableLayout, opts: { wallGap?: number; tiltDeg?: number; shadows?: boolean } = {}): CctvModel {
  const gap = opts.wallGap ?? CCTV.wallGap;
  const tilt = ((opts.tiltDeg ?? CCTV.tiltDeg) * Math.PI) / 180;
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const g = <T extends THREE.BufferGeometry>(x: T): T => (geos.push(x), x);
  const m = <T extends THREE.Material>(x: T): T => (mats.push(x), x);
  const shell = m(new THREE.MeshStandardMaterial({ color: 0xd9d6cc, roughness: 0.55, metalness: 0.05 }));
  const shellDark = m(new THREE.MeshStandardMaterial({ color: 0x8d8b84, roughness: 0.6, metalness: 0.1 }));
  const black = m(new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.35, metalness: 0.3 }));
  const glass = m(new THREE.MeshStandardMaterial({ color: 0x0b1424, roughness: 0.08, metalness: 0.6, emissive: 0x0a1830, emissiveIntensity: 0.5 }));
  const steel = m(new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.45, metalness: 0.7 }));
  const rubber = m(new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.8, metalness: 0 }));
  const boxMat = m(new THREE.MeshStandardMaterial({ color: 0x7c8086, roughness: 0.75, metalness: 0.15 }));
  const copper = m(new THREE.MeshStandardMaterial({ color: 0xc8743a, roughness: 0.4, metalness: 0.8 }));
  const ledMat = m(new THREE.MeshStandardMaterial({ color: 0x3a0806, roughness: 0.3, emissive: LED_ON, emissiveIntensity: 2 }));

  const object = new THREE.Group();
  object.name = 'cctv';
  object.position.set(lens[0], lens[1], lens[2]);
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, at: Vec3Tuple, cast = true): THREE.Mesh => {
    const me = new THREE.Mesh(geo, mat);
    me.position.set(at[0], at[1], at[2]);
    // P5-019: a region over its draw budget may draw a camera without shadow map shadows (`CameraSpawn.shadows`).
    me.castShadow = cast && opts.shadows !== false;
    me.receiveShadow = true;
    parent.add(me);
    return me;
  };

  // ---- Bracket: wall plate (screws), arm, ball joint. Built in the heading's frame (+z out of the wall).
  const mount = new THREE.Group();
  mount.rotation.y = baseYaw;
  object.add(mount);
  mesh(g(new THREE.BoxGeometry(0.085, 0.12, 0.014)), shellDark, mount, [0, -0.01, -gap + 0.007]);
  const screw = g(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 8));
  for (const y of [0.035, -0.055]) {
    const sc = mesh(screw, steel, mount, [0, y, -gap + 0.016], false);
    sc.rotation.x = Math.PI / 2;
  }
  const arm = mesh(g(new THREE.CylinderGeometry(0.011, 0.014, gap - 0.02, 10)), shellDark, mount, [0, 0, -gap / 2 + 0.003]);
  arm.rotation.x = Math.PI / 2;
  mesh(g(new THREE.SphereGeometry(0.02, 12, 8)), shellDark, mount, [0, 0, 0]);

  // ---- Pan head: a neck under the joint, then the tilted housing.
  const pan = new THREE.Group();
  pan.rotation.y = baseYaw;
  object.add(pan);
  mesh(g(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 10)), shellDark, pan, [0, -0.02, 0]);
  const head = new THREE.Group();
  head.position.set(0, -0.035, 0);
  head.rotation.x = tilt;
  pan.add(head);
  const L = 0.19;
  const W = 0.075;
  const H = 0.068;
  const z0 = -0.05;
  const zc = z0 + L / 2;
  mesh(g(new THREE.BoxGeometry(W, H, L)), shell, head, [0, -H / 2, zc]);
  // Back cap, a little darker and smaller, and a seam band near the front.
  mesh(g(new THREE.BoxGeometry(W * 0.92, H * 0.9, 0.012)), shellDark, head, [0, -H / 2, z0 - 0.005]);
  mesh(g(new THREE.BoxGeometry(W + 0.003, H + 0.003, 0.006)), shellDark, head, [0, -H / 2, z0 + L - 0.035], false);
  // Sun hood: a top plate wider than the housing, overhanging the front, and two short side skirts.
  mesh(g(new THREE.BoxGeometry(W + 0.016, 0.006, L + 0.035)), shell, head, [0, 0.004, zc + 0.02]);
  const skirt = g(new THREE.BoxGeometry(0.004, 0.022, 0.07));
  for (const sx of [1, -1]) mesh(skirt, shell, head, [sx * (W / 2 + 0.006), -0.008, z0 + L + 0.0], false);
  // Lens: bezel ring and dark glass on the front face.
  const front = z0 + L;
  const bezel = mesh(g(new THREE.CylinderGeometry(0.025, 0.027, 0.014, 18)), black, head, [0, -H / 2 - 0.002, front + 0.006], false);
  bezel.rotation.x = Math.PI / 2;
  const lensGlass = mesh(g(new THREE.CircleGeometry(0.018, 18)), glass, head, [0, -H / 2 - 0.002, front + 0.0135], false);
  lensGlass.name = 'cctv_lens';
  // P6-018: the sprinklers' fog: a pale wet film over the glass and the bezel's mouth, off until the rain comes.
  const fogMat = m(new THREE.MeshStandardMaterial({ color: 0xc4d2da, roughness: 0.62, metalness: 0, transparent: true, opacity: 0.86, depthWrite: false }));
  const fog = mesh(g(new THREE.CircleGeometry(0.0225, 18)), fogMat, head, [0, -H / 2 - 0.002, front + 0.0148], false);
  fog.name = 'cctv_lens_fog';
  fog.visible = false;
  // The LED: a small bead up and to the left of the lens.
  // Clear of the lens bezel (radius 0.027 round the lens) and inside the housing's front face.
  const ledRing = mesh(g(new THREE.CylinderGeometry(0.0082, 0.0082, 0.004, 12)), black, head, [0.0265, -0.0125, front + 0.002], false);
  ledRing.rotation.x = Math.PI / 2;
  const led = mesh(g(new THREE.SphereGeometry(0.0062, 12, 8)), ledMat, head, [0.0265, -0.0125, front + 0.0035], false);
  led.name = 'cctv_led';
  // Cable gland at the back bottom of the housing.
  const gland = mesh(g(new THREE.CylinderGeometry(0.007, 0.007, 0.02, 8)), rubber, head, [0, -H + 0.004, z0 + 0.03], false);
  gland.rotation.z = 0;

  // ---- Cable: down the wall, along the floor, into the box. Three pieces so the cut can take the middle out.
  const path = cable.path.map((p) => new THREE.Vector3(p[0] - lens[0], p[1] - lens[1], p[2] - lens[2]));
  const mid = path[cable.biteIndex] as THREE.Vector3;
  const al = new THREE.Vector3(cable.along[0], 0, cable.along[1]);
  const cutA = mid.clone().addScaledVector(al, -0.016);
  const cutB = mid.clone().addScaledVector(al, 0.016);
  const R = 0.006;
  const tube = (pts: THREE.Vector3[], segs: number): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const me = mesh(g(new THREE.TubeGeometry(curve, segs, R, 8, false)), rubber, object, [0, 0, 0]);
    return me;
  };
  tube([...path.slice(0, cable.biteIndex), cutA], 48);
  const middle = tube([cutA, mid, cutB], 2);
  middle.name = 'cctv_cable_mid';
  tube([cutB, ...path.slice(cable.biteIndex + 1)], 24);
  // Copper ends, shown once it is cut.
  const ends: THREE.Mesh[] = [];
  const endGeo = g(new THREE.CylinderGeometry(R * 0.55, R * 0.55, 0.008, 8));
  for (const [p, dir] of [[cutA, 1], [cutB, -1]] as Array<[THREE.Vector3, number]>) {
    const e = mesh(endGeo, copper, object, [p.x + al.x * dir * 0.003, p.y, p.z + al.z * dir * 0.003], false);
    e.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), al);
    e.visible = false;
    ends.push(e);
  }
  // Junction box against the wall at the end of the run, with a grommet where the cable goes in.
  const boxGroup = new THREE.Group();
  boxGroup.position.set(cable.box[0] - lens[0], cable.box[1] - lens[1], cable.box[2] - lens[2]);
  boxGroup.rotation.y = baseYaw;
  object.add(boxGroup);
  mesh(g(new THREE.BoxGeometry(0.09, 0.07, 0.04)), boxMat, boxGroup, [0, 0.035, 0.02 + 0.002]);
  mesh(g(new THREE.BoxGeometry(0.094, 0.008, 0.044)), shellDark, boxGroup, [0, 0.071, 0.022], false);

  // Clips holding the cable to the wall every 40 cm or so on the way down.
  const clipGeo = g(new THREE.BoxGeometry(0.02, 0.008, 0.012));
  const top = path[0] as THREE.Vector3;
  const bottom = path[1] as THREE.Vector3;
  const n = Math.max(1, Math.floor((top.y - bottom.y) / 0.45));
  for (let i = 1; i <= n; i++) {
    const p = top.clone().lerp(bottom, i / (n + 1));
    const c = mesh(clipGeo, steel, object, [p.x, p.y, p.z], false);
    c.rotation.y = baseYaw;
  }

  return {
    object,
    pan,
    led,
    setLed(level: number) {
      ledMat.emissiveIntensity = 0.1 + 1.9 * Math.max(0, Math.min(1, level));
      ledMat.emissive.copy(LED_ON);
      if (level <= 0) ledMat.emissiveIntensity = 0;
    },
    setCut(cut: boolean) {
      middle.visible = !cut;
      for (const e of ends) e.visible = cut;
    },
    setFogged(on: boolean) {
      fog.visible = on;
    },
    stats() {
      let triangles = 0;
      let meshes = 0;
      object.traverse((o) => {
        const me = o as THREE.Mesh;
        if (!me.isMesh || !me.visible) return;
        meshes++;
        const geo = me.geometry;
        triangles += (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
      });
      return { triangles: Math.round(triangles), meshes };
    },
    dispose() {
      object.removeFromParent();
      for (const x of geos) x.dispose();
      for (const x of mats) x.dispose();
    },
  };
}
