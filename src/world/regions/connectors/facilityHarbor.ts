import * as THREE from 'three';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import type { Practical } from '../../../render/materials';
import type { RegionLook } from '../../../render/look';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import type { Placement } from '../../prefabs/placement';
import type { V3 } from '../../prefabs/parts';
import { castsShadow } from '../../prefabs/propMats';
import { ConnectorKit, pathCapsules, pathNearest, pathPointAt, pipeRun, solidGround } from '../../prefabs/connectors/kit';
import { CULVERT, CULVERT_PATH, culvertLength, ENDS, FACILITY_HARBOR_ANCHORS, GRATES } from './facilityHarborLayout';

/**
 * conn_facility_harbor (P6-021): the yard's storm culvert from the Kujo facility's dock lip to the harbor's gate (layout in
 * `facilityHarborLayout.ts`, pieces from the connector kit). One clear way, no guards, no pole, line or cord: M44's eight prisoners
 * walk it. A concrete pipe with a long S, two street grates in its crown (a cold light down each, wet bed under them), the dock's
 * tubes behind the start and the yard's sodium lamp ahead (the goal). No bake (a short trip): render only fills under the crown.
 */
const ID = 'conn_facility_harbor';
export const CONN_FH_LOOK = {
  exposureBoost: 1.5,
  aoScale: 1.3,
  look: { envScale: 0.6, fogColor: 0x0c1418, vignette: 0.5 } satisfies RegionLook,
  liner: 0xc0c4c0,
  bed: 0x8a8c86,
} as const;

async function build(ctx: BuildContext, _variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const k = new ConnectorKit();
  const pb = k.pb;
  const propKit = new PropKit();
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const path = CULVERT_PATH();
  const total = culvertLength();
  const C = CULVERT;

  pipeRun(k, {
    path,
    r: C.r,
    cy: C.cy,
    seed: 53,
    mat: 'soot',
    ceiling: C.ceiling,
    halfWidth: C.halfW,
    glow: [
      { end: 'start', color: ENDS[0].glow, peak: 0.4, reach: 1.1 },
      { end: 'end', color: ENDS[1].glow, peak: 0.45, reach: 1.5 },
    ],
    color: CONN_FH_LOOK.liner,
    bedColor: CONN_FH_LOOK.bed,
    seams: 1.2,
    tag: 'culvert',
  });

  // ---- Each end: a broken grating across the bore, the bore a hand past it (shaded, never black), a plug nobody walks through, a
  // light behind it aimed back down the pipe.
  ENDS.forEach((e, i) => {
    const q = i === 0 ? (path[0] as { p: [number, number]; yaw: number }) : (path[path.length - 1] as { p: [number, number]; yaw: number });
    const out = i === 0 ? q.yaw + Math.PI : q.yaw;
    const dx = Math.sin(out);
    const dz = Math.cos(out);
    const sx = Math.cos(out);
    const sz = -Math.sin(out);
    const gx = q.p[0] + dx * 0.05;
    const gz = q.p[1] + dz * 0.05;
    for (let b = -3; b <= 3; b++) {
      const u = b * 0.075;
      const half = Math.sqrt(Math.max(0, C.r * C.r - u * u)) - 0.01;
      // The harbor end's grating hangs open: its bars stop short of the floor on the walked side.
      const y0 = i === 1 ? C.cy + half * (b === 0 || b === 1 || b === -1 ? 0.55 : -0.2) : C.cy - half;
      const y1 = C.cy + half;
      pb.box('rust', 0x7a5a48, [0.012, y1 - y0, 0.012], { at: [gx + sx * u, (y0 + y1) / 2, gz + sz * u] });
    }
    const ring = new THREE.TorusGeometry(C.r - 0.004, 0.012, 4, 28);
    pb.add('rust', 0x7a6658, ring, { at: [gx, C.cy, gz], rot: [0, out, 0] });
    const cap = new THREE.CircleGeometry(C.r, 28);
    const from = pb.parts.length;
    pb.add('concrete', i === 0 ? 0x6a747c : 0x8a6a48, cap, { at: [q.p[0] + dx * 0.24, C.cy, q.p[1] + dz * 0.24], rot: [0, out + Math.PI, 0] });
    pb.shade(from, () => 0.75);
    k.solid([gx - 0.35, -0.05, gz - 0.35], [gx + 0.35, 0.5, gz + 0.35], 'metal', 0, { draw: false, tag: 'culvert_plug' });
    const l = new THREE.SpotLight(e.color, e.cd, 3.4, 0.5, 0.85, 1.2);
    l.position.set(q.p[0] + dx * 0.16, C.cy + 0.08, q.p[1] + dz * 0.16);
    l.target.position.set(q.p[0] - dx * 1.6, 0.02, q.p[1] - dz * 1.6);
    l.castShadow = false;
    root.add(l, l.target);
    practicals.push({ light: l, lightBase: e.cd, minOn: 1 });
  });

  // ---- The street grates: a dark steel frame in the crown, its bars over a lit slot, a cold light down it, the wet bed under it.
  const skyMat = propKit.surfaces.track(new THREE.MeshBasicMaterial({ color: 0x7a98b4 }));
  const slotGeos: THREE.BufferGeometry[] = [];
  for (const s of GRATES) {
    const p = pathPointAt(path, s);
    const i = Math.max(0, path.findIndex((q) => q.s >= s));
    const yaw = (path[i] as { yaw: number }).yaw;
    const top = C.cy + C.r - 0.012;
    const slot = new THREE.PlaneGeometry(0.26, 0.42);
    slot.rotateX(Math.PI / 2);
    slot.rotateY(yaw);
    slot.translate(p[0], top, p[1]);
    slotGeos.push(slot);
    for (const u of [-0.15, 0.15]) pb.box('rust', 0x4a4038, [0.022, 0.022, 0.46], { at: [p[0] + Math.cos(yaw) * u, top - 0.012, p[1] - Math.sin(yaw) * u], rot: [0, yaw, 0] });
    for (let b = -3; b <= 3; b++) pb.box('rust', 0x3e362e, [0.3, 0.014, 0.018], { at: [p[0] + Math.sin(yaw) * b * 0.07, top - 0.014, p[1] + Math.cos(yaw) * b * 0.07], rot: [0, yaw, 0] });
    const l = new THREE.SpotLight(0xa8c4dc, 1.5, 1.4, 0.9, 0.8, 1.1);
    l.position.set(p[0], top - 0.02, p[1]);
    l.target.position.set(p[0], 0, p[1]);
    l.castShadow = false;
    root.add(l, l.target);
    practicals.push({ light: l, lightBase: 1.5, minOn: 1 });
    // The wet patch: a darker stain on the bed, a leaf and a scrap washed down the grate.
    pb.box('glass', 0x3a4650, [0.4, 0.0014, 0.62], { at: [p[0], 0.0022, p[1]], rot: [0, yaw + 0.08, 0] });
    pb.box('cloth', 0x5a5226, [0.05, 0.002, 0.07], { at: [p[0] + 0.06, 0.003, p[1] + 0.12], rot: [0, 0.7, 0.05] });
  }
  const slotGeo = new THREE.BufferGeometry();
  {
    const merged = slotGeos.map((g) => g.toNonIndexed());
    const pos: number[] = [];
    for (const g of merged) pos.push(...(g.getAttribute('position').array as Float32Array));
    slotGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    for (const g of [...slotGeos, ...merged]) g.dispose();
    const m = new THREE.Mesh(slotGeo, skyMat);
    m.name = 'conn_fh_slots';
    root.add(m);
  }
  // Faint cool fills under the crown (render only), so the bends read between the grates.
  for (const u of [0.14, 0.34, 0.54, 0.74, 0.9]) {
    const mid = pathPointAt(path, total * u);
    const f = new THREE.PointLight(0xa8bccc, 1.15, 3.2, 0.9);
    f.position.set(mid[0], C.cy + 0.08, mid[1]);
    f.userData['noLight'] = true;
    root.add(f);
  }

  // ---- Silt along the bed's middle, small things washed down from the yard.
  for (let s = 0.5; s < total - 0.5; s += 0.3) {
    const p = pathPointAt(path, s);
    const i = Math.max(0, path.findIndex((q) => q.s >= s));
    const yaw = (path[i] as { yaw: number }).yaw;
    pb.box('dust', 0x4a4a44, [0.09, 0.0012, 0.22], { at: [p[0] + Math.cos(yaw) * 0.04 * Math.sin(s * 3), 0.0016, p[1] - Math.sin(yaw) * 0.04 * Math.sin(s * 3)], rot: [0, yaw + 0.1, 0] });
  }
  const smalls: Placement[] = [];
  for (const [s, id, side] of [[1.3, 'bottle_cap', 0.08], [2.9, 'cigarette_butt', -0.09], [4.1, 'pull_tab', 0.1], [6.2, 'cigarette_butt', 0.08], [7.8, 'bottle_cap', -0.1], [9.2, 'coin', 0.09], [11.4, 'pull_tab', -0.08], [12.9, 'cigarette_butt', 0.09]] as const) {
    const p = pathPointAt(path, s);
    const i = Math.max(0, path.findIndex((q) => q.s >= s));
    const yaw = (path[i] as { yaw: number }).yaw;
    smalls.push({ id, pos: [p[0] + Math.cos(yaw) * side, 0.002, p[1] - Math.sin(yaw) * side], yaw: s * 2 });
  }
  const batch = new PropBatch(propKit, { origin: [-8, -3], cell: 20 });
  batch.placeAll(smalls);
  const props = batch.build();
  root.add(props.group);
  disposers.push(() => props.dispose());

  await ctx.slice?.();
  // ---- The ground round the culvert (colliders only): no free space for the camera outside it.
  let mnx = Infinity;
  let mnz = Infinity;
  let mxx = -Infinity;
  let mxz = -Infinity;
  for (const q of path) {
    mnx = Math.min(mnx, q.p[0]);
    mxx = Math.max(mxx, q.p[0]);
    mnz = Math.min(mnz, q.p[1]);
    mxz = Math.max(mxz, q.p[1]);
  }
  solidGround(k, { min: [mnx - 0.7, -0.4, mnz - 0.7], max: [mxx + 0.7, 0.9, mxz + 0.7], cell: 0.14, margin: 0.02, open: pathCapsules(path, C.cy, C.r + 0.01) });
  await ctx.slice?.();

  const geos = pb.build();
  for (const [mat, geo] of geos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && mat !== 'haze';
    m.receiveShadow = true;
    m.name = `conn_fh_${mat}`;
    root.add(m);
  }

  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(FACILITY_HARBOR_ANCHORS())) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const mid = pathPointAt(path, total / 2);
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    culvert: pose([pathPointAt(path, 0.5)[0], 0.2, pathPointAt(path, 0.5)[1]], [mid[0], 0.12, mid[1]]),
  };

  const floorHalf = C.halfW - 0.006;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  const cameraGuide = (f: [number, number, number], facing: number): number | null => {
    if (f[1] > C.ceiling) return null;
    const near = pathNearest(path, f[0], f[2]);
    if (near.d > 0.3) return null;
    const back = wrap(near.yaw + Math.PI);
    const off = (a: number): number => Math.abs(wrap(a - facing));
    return off(near.yaw) <= off(back) ? near.yaw : back;
  };
  const tubeAt = (f: [number, number, number], behind?: { yaw: number; dist: number }): { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null => {
    if (f[1] > C.ceiling) return null;
    const near = pathNearest(path, f[0], f[2]);
    if (near.d > 0.3) return null;
    if (!behind) return { yaw: near.yaw, halfWidth: floorHalf, side: near.side };
    const fwd = Math.cos(wrap(behind.yaw - near.yaw)) >= 0;
    const heading = fwd ? near.yaw : wrap(near.yaw + Math.PI);
    const s = Math.max(0, Math.min(total, near.s + (fwd ? -behind.dist : behind.dist)));
    return { yaw: near.yaw, halfWidth: floorHalf, side: near.side, heading, rail: pathPointAt(path, s) };
  };

  return {
    id: ID,
    root,
    colliders: k.colliders,
    anchors,
    cameraPoses,
    cameraGuide,
    tubeAt,
    reverb: 'pipe',
    indoor: true,
    env: 'interior',
    foleyDamp: true,
    exposureBoost: CONN_FH_LOOK.exposureBoost,
    aoScale: CONN_FH_LOOK.aoScale,
    look: CONN_FH_LOOK.look,
    practicals,
    shadow: { center: new THREE.Vector3(mid[0], 0.3, mid[1]), halfSize: 3, follow: true },
    groundY: 0,
    // The prisoner line's nav (it keeps to the rat grid when it loses the trail).
    ratNav: { min: [mnx - 0.5, mnz - 0.5], max: [mxx + 0.5, mxz + 0.5] },
    debugCommand: (cmd) => {
      if (cmd !== 'connectorLayout') return undefined;
      return { id: ID, length: +total.toFixed(3), culvert: C, grates: GRATES, colliders: k.colliders.length, smalls: smalls.length, drawn: [...geos.keys()], route: Array.from({ length: Math.ceil(total / 0.5) + 1 }, (_, i) => pathPointAt(path, Math.min(total, i * 0.5))) };
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos.values()) g.dispose();
      slotGeo.dispose();
      propKit.dispose();
    },
  };
}

export const connFacilityHarbor: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
