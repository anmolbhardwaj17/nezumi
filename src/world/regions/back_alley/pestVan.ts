import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import { getTexture, releaseTexture } from '../../../assets/registry';
import type { LightSource } from '../../../systems/light';
import type { Practical } from '../../../render/materials';
import { quadCard, type LightMotionSet } from '../../../render/lightMotion';
import { makeDecalMaterial } from '../../prefabs/decals';
import type { SurfaceKit } from '../../prefabs/geom';
import { BA, PEST_VAN, VAN_BEAM } from './layout';

/**
 * P3-029: the Kujo Pest Control van of M16 (dusk): a white light van parked nose in past the alley's end barrier. Now and
 * then (`VAN_BEAM.every`) the driver noses it round toward the north wall and backs it off again, the headlights up: a light
 * motion sweep card lights the mouth, the floor and the walls along the beams (render only, P2B-026), and a stealth only
 * spot (`stealth`, `BuiltRegion.stealthLights`) gives the light gem and the guards the same beam while it shines. Between
 * passes only the parking lights glow and the beam is 0 cd. The van is a separate group (never a bake occluder: it moves).
 *
 * Pure numbers for the pass (`vanYaw`, `beamDir`) so a unit test can check where the beam points.
 */
export const SWEEP_ID = 'kujo_van_headlights';

/** The van's heading at pass progress u (0..1): out toward the north wall and back (`turn` at the middle). */
export const vanYaw = (u: number): number => PEST_VAN.yaw - PEST_VAN.turn * Math.sin(Math.PI * Math.min(1, Math.max(0, u)));

/** The beam's unit direction at heading `yaw` (a little down: the lamps are 0.65 m up, the beam reaches the floor at ~12 m). */
export function beamDir(yaw: number): Vec3Tuple {
  const dy = -0.045;
  const k = 1 / Math.hypot(1, dy);
  return [Math.sin(yaw) * k, dy * k, Math.cos(yaw) * k];
}

/** The rear axle (the van turns about it), on the street. */
const pivot = (): Vec3Tuple => {
  const back = PEST_VAN.length - PEST_VAN.axle;
  return [PEST_VAN.nose[0] - Math.sin(PEST_VAN.yaw) * back, PEST_VAN.nose[1], PEST_VAN.nose[2] - Math.cos(PEST_VAN.yaw) * back];
};

/** The headlights' midpoint at heading `yaw` (world). */
export function lampAt(yaw: number): Vec3Tuple {
  const p = pivot();
  const f = PEST_VAN.length - PEST_VAN.axle;
  return [p[0] + Math.sin(yaw) * f, p[1] + 0.66, p[2] + Math.cos(yaw) * f];
}

export interface PestVan {
  group: THREE.Group;
  stealth: LightSource;
  /** Per step after the light motion update: the van's turn, its lamps' glow, the stealth beam. */
  update(): void;
  info(): { yaw: number; u: number; level: number; cd: number; dir: Vec3Tuple };
  dispose(): void;
}

export function buildPestVan(o: { kit: SurfaceKit; motion: LightMotionSet; practicals: Practical[]; geos: THREE.BufferGeometry[]; fy: number }): PestVan {
  const { kit, geos } = o;
  const V = PEST_VAN;
  const group = new THREE.Group();
  group.name = 'kujo_van';
  const body = new THREE.Group();
  group.add(body);
  const pv = pivot();
  group.position.set(pv[0], pv[1], pv[2]);
  group.rotation.set(0, V.yaw, 0);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: Vec3Tuple, rot?: Vec3Tuple, cast = true): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (rot) m.rotation.set(...rot);
    m.castShadow = cast;
    m.receiveShadow = true;
    body.add(m);
    return m;
  };
  // Local frame: +z forward (the nose at z = length - axle), x to the van's left, y up from the street; the rear axle at 0.
  const zF = V.length - V.axle;
  const zR = -V.axle;
  const hw = V.width / 2;
  // P7-213: the white work van paint with its grime (decoded at 512 px, no normal map); the body's extrude UVs are metres, so
  // they are scaled to the texture's repeat below.
  const white = kit.surface({ texture: 'tex_van_paint_white', width: 512, tint: 0xf4f2ee, roughness: 0.42, metalness: 0.1 });
  const grey = kit.surface({ color: 0x3a3d42, roughness: 0.7, metalness: 0.1 });
  const rubber = kit.surface({ color: 0x141518, roughness: 0.9, wet: false });
  const hub = kit.surface({ color: 0x9aa0a6, roughness: 0.45, metalness: 0.5 });
  const red = kit.surface({ color: 0xb8241c, roughness: 0.5 });
  const glass = kit.track(new THREE.MeshStandardMaterial({ color: 0x14181e, roughness: 0.12, metalness: 0.6 }));
  const plate = kit.surface({ color: 0xe8e4d4, roughness: 0.6, wet: false });
  // The body: a cab over van in side profile (flat nose, short sloped screen), drawn in (local z, y) and extruded across the
  // width (the shape's x turns onto local z, the extrusion onto local x).
  const SCREEN = { z0: zF - 0.62, y0: V.height, z1: zF - 0.08, y1: 1.28 } as const;
  {
    const sh = new THREE.Shape();
    const pts: Array<[number, number]> = [[zR, 0.24], [zR, 1.84], [zR + 0.05, V.height - 0.02], [SCREEN.z0, SCREEN.y0], [SCREEN.z1, SCREEN.y1], [zF, 1.14], [zF, 0.26], [zF - 0.08, 0.22]];
    sh.moveTo(pts[0]![0], pts[0]![1]);
    for (const [z, y] of pts.slice(1)) sh.lineTo(z, y);
    sh.closePath();
    const w = V.width - 0.04;
    const geo = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 4 });
    geo.rotateY(-Math.PI / 2);
    geo.translate(w / 2, 0, 0);
    geo.computeVertexNormals();
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const tile = (white.userData['tileMeters'] as number | undefined) ?? 1.5;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
    uv.needsUpdate = true;
    add(geo, white, [0, 0, 0]);
  }
  // Glass: the screen, the cab's door windows, the slide door's and the rear windows.
  {
    const dz = SCREEN.z1 - SCREEN.z0;
    const dy = SCREEN.y0 - SCREEN.y1;
    const len = Math.hypot(dz, dy);
    const phi = -Math.atan2(dz, dy);
    // 2.1 cm out along the screen's normal (forward and up), past the bevel.
    const n: Vec3Tuple = [0, -Math.sin(phi), Math.cos(phi)];
    add(new THREE.PlaneGeometry(V.width - 0.2, len - 0.1), glass, [0, (SCREEN.y0 + SCREEN.y1) / 2 + n[1] * 0.021, (SCREEN.z0 + SCREEN.z1) / 2 + n[2] * 0.021], [phi, 0, 0], false);
    for (const s of [1, -1]) {
      add(new THREE.PlaneGeometry(0.62, 0.48), glass, [s * (hw + 0.004), 1.56, zF - 0.78], [0, (s * Math.PI) / 2, 0], false);
      add(new THREE.PlaneGeometry(1.25, 0.46), glass, [s * (hw + 0.004), 1.56, 0.85], [0, (s * Math.PI) / 2, 0], false);
    }
    add(new THREE.PlaneGeometry(V.width - 0.3, 0.5), glass, [0, 1.55, zR - 0.026], [0, Math.PI, 0], false);
  }
  // The Kujo red stripe down both sides and the logo on the slide doors (decal_kujo_van_logo; the placeholder until art).
  const logoId = 'decal_kujo_van_logo' as const;
  const logoTex = getTexture(logoId);
  const logoMat = kit.track(makeDecalMaterial(logoId, logoTex));
  for (const s of [1, -1]) {
    add(new THREE.BoxGeometry(0.006, 0.09, V.length - 0.1), red, [s * (hw + 0.002), 0.86, (zF + zR) / 2], undefined, false);
    add(new THREE.PlaneGeometry(0.62, 0.62), logoMat, [s * (hw + 0.007), 1.2, 0.95], [0, (s * Math.PI) / 2, 0], false);
    // Door seams, the slide door's rail and a handle.
    add(new THREE.BoxGeometry(0.006, 1.1, 0.012), grey, [s * (hw + 0.005), 0.9, zF - 1.2], undefined, false);
    add(new THREE.BoxGeometry(0.006, 0.012, 1.4), grey, [s * (hw + 0.006), 1.36, 0.9], undefined, false);
    add(new THREE.BoxGeometry(0.02, 0.025, 0.14), grey, [s * (hw + 0.014), 1.05, zF - 1.05], undefined, false);
    // A side mirror on a stalk.
    add(new THREE.BoxGeometry(0.05, 0.16, 0.11), grey, [s * (hw + 0.12), 1.45, zF - 0.2]);
    add(new THREE.BoxGeometry(0.12, 0.02, 0.02), grey, [s * (hw + 0.06), 1.42, zF - 0.2], undefined, false);
  }
  // Wipers at the screen's foot, the grille's slats, a roof rack with a folded step ladder and a spray tank on it.
  for (const s of [1, -1]) add(new THREE.BoxGeometry(0.62, 0.012, 0.014), grey, [s * 0.36, SCREEN.y1 + 0.04, SCREEN.z1 + 0.02], [-0.8, 0, s * 0.18], false);
  for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.86, 0.012, 0.01), grey, [0, 0.58 + k * 0.026, zF + 0.034], undefined, false);
  for (const z of [zR + 0.35, zF - 0.95]) add(new THREE.BoxGeometry(V.width - 0.1, 0.03, 0.04), grey, [0, V.height + 0.06, z]);
  for (const s of [1, -1]) add(new THREE.BoxGeometry(0.03, 0.05, zF - 0.95 - zR - 0.25), grey, [s * (hw - 0.08), V.height + 0.03, (zR + 0.35 + zF - 0.95) / 2], undefined, false);
  for (const s of [1, -1]) add(new THREE.BoxGeometry(0.035, 0.03, 2.1), hub, [0.35 + s * 0.17, V.height + 0.095, (zR + zF) / 2 - 0.3]);
  for (let k = 0; k < 7; k++) add(new THREE.BoxGeometry(0.34, 0.02, 0.025), hub, [0.35, V.height + 0.1, (zR + zF) / 2 - 1.3 + k * 0.33], undefined, false);
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.62, 14), kit.surface({ color: 0xd8c84a, roughness: 0.5 }), [-0.42, V.height + 0.25, zR + 0.75], [Math.PI / 2, 0, 0]);
  // Bumpers, the grille, plates, wheels in their arches.
  add(new THREE.BoxGeometry(V.width + 0.04, 0.16, 0.12), grey, [0, 0.36, zF + 0.02]);
  add(new THREE.BoxGeometry(V.width + 0.04, 0.16, 0.12), grey, [0, 0.36, zR - 0.02]);
  add(new THREE.BoxGeometry(0.9, 0.12, 0.012), grey, [0, 0.62, zF + 0.026], undefined, false);
  add(new THREE.BoxGeometry(0.33, 0.165, 0.012), plate, [0, 0.36, zF + 0.085], undefined, false);
  add(new THREE.BoxGeometry(0.33, 0.165, 0.012), plate, [0, 0.62, zR - 0.026], undefined, false);
  for (const z of [0, zF - 0.62]) {
    for (const s of [1, -1]) {
      add(new THREE.CylinderGeometry(0.3, 0.3, 0.19, 18), rubber, [s * (hw - 0.1), 0.3, z], [0, 0, Math.PI / 2]);
      add(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 14), hub, [s * (hw - 0.095), 0.3, z], [0, 0, Math.PI / 2], false);
      add(new THREE.BoxGeometry(0.03, 0.08, 0.72), grey, [s * (hw + 0.002), 0.62, z], undefined, false);
    }
  }
  // The lamps: headlights (their glow follows the pass; the parking glow between), tail lights.
  const headMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a2a26, emissive: 0xfff0d6, emissiveIntensity: 0.3, roughness: 0.3 }));
  const tailMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a0806, emissive: 0xff2a1a, emissiveIntensity: 0.9, roughness: 0.4 }));
  o.practicals.push({ material: tailMat, emissiveBase: 0.9, minOn: 0.9 });
  for (const s of [1, -1]) {
    add(new THREE.BoxGeometry(0.26, 0.12, 0.02), headMat, [s * (hw - 0.2), 0.66, zF + 0.028], undefined, false);
    add(new THREE.BoxGeometry(0.12, 0.26, 0.02), tailMat, [s * (hw - 0.1), 0.9, zR - 0.028], undefined, false);
  }

  // The sweep card: the street in the mouth, the alley floor and both walls along the beams (fading at the open ends).
  const x1 = BA.x1;
  const geo = quadCard([
    { o: [BA.curbX - 0.3, BA.street + 0.007, BA.zN - 0.5], a: [x1 + 0.7 - BA.curbX + 0.3, 0, 0], b: [0, 0, BA.zS - BA.zN + 1.0], fade: [0, 0.4, 0.5, 0.5] },
    { o: [x1 - 13, o.fy, BA.zN + 0.01], a: [13 - (x1 - BA.curbX) + 0.02, 0, 0], b: [0, 0, BA.zS - BA.zN - 0.02], fade: [3.5, 0, 0, 0] },
    { o: [x1 - 13, 0, BA.zN + 0.012], a: [13, 0, 0], b: [0, 2.8, 0], fade: [3.5, 0, 0, 1.2] },
    { o: [x1 - 13, 0, BA.zS - 0.012], a: [13, 0, 0], b: [0, 2.8, 0], fade: [3.5, 0, 0, 1.2] },
  ]);
  o.motion.addSweep({
    id: SWEEP_ID,
    kind: 'headlight',
    mode: 'spot',
    geometry: geo,
    color: 0xfff0d8,
    gain: 0.55,
    every: { ...VAN_BEAM.every },
    spot: { cone: [17, 6], spill: 0.03, reach: 7 },
    path: (u) => {
      const y = vanYaw(u);
      return { lamp: lampAt(y), dir: beamDir(y) };
    },
    focus: (u) => {
      const l = lampAt(vanYaw(u));
      const d = beamDir(vanYaw(u));
      return [l[0] + d[0] * 6, 0.4, l[2] + d[2] * 6];
    },
    focusRadius: 2,
  });

  // The stealth beam: fixed at the mouth (inside the barrier), aimed along the van's real heading at the real pass.
  let u = 0;
  let level = 0;
  let dir: Vec3Tuple = beamDir(V.yaw);
  const stealth: LightSource = {
    kind: 'spot',
    pos: [...VAN_BEAM.at],
    get intensity(): number {
      return VAN_BEAM.cd * level;
    },
    distance: VAN_BEAM.distance,
    decay: VAN_BEAM.decay,
    get dir(): Vec3Tuple {
      return dir;
    },
    angle: VAN_BEAM.angle,
    penumbra: VAN_BEAM.penumbra,
    id: 'kujo_van_beam',
  };
  let drawnYaw: number = V.yaw;
  return {
    group,
    stealth,
    update: () => {
      const s = o.motion.sweepNow(SWEEP_ID);
      u = s?.u ?? 0;
      level = s?.level ?? 0;
      dir = beamDir(vanYaw(level > 0 ? u : 0));
      drawnYaw = vanYaw(level > 0 ? (s?.drawnU ?? 0) : 0);
      group.rotation.y = drawnYaw;
      headMat.emissiveIntensity = 0.3 + 2.4 * level;
    },
    info: () => ({ yaw: Number(drawnYaw.toFixed(4)), u: Number(u.toFixed(3)), level: Number(level.toFixed(3)), cd: Number((VAN_BEAM.cd * level).toFixed(2)), dir: dir.map((n) => Number(n.toFixed(3))) as Vec3Tuple }),
    dispose: () => {
      releaseTexture(logoId);
    },
  };
}
