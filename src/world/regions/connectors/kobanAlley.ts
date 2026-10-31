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
import { DUCT, DUCT_PATH, ductLength, ENDS, KOBAN_ALLEY_ANCHORS } from './kobanAlleyLayout';

/**
 * conn_koban_alley (P5-018): the koban's old exhaust duct from its exit vent (the alley nook behind the station) to the back
 * alley's wall vent (layout in `kobanAlleyLayout.ts`, pieces from the connector kit). One clear way, no guards: a short jog of
 * galvanised duct with louvres at each end, the nook's warm bulb behind one, the alley's cool night behind the other (the goal).
 * No bake (a short trip): render only fills under the crown so the bends read.
 */
const ID = 'conn_koban_alley';
export const CONN_KA_LOOK = {
  exposureBoost: 1.6,
  aoScale: 1.4,
  look: { envScale: 0.6, fogColor: 0x0c1418, vignette: 0.55 } satisfies RegionLook,
  liner: 0x8e9a9e,
  bed: 0x7e8482,
} as const;

async function build(ctx: BuildContext, _variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const k = new ConnectorKit();
  const pb = k.pb;
  const propKit = new PropKit();
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const path = DUCT_PATH();
  const total = ductLength();

  pipeRun(k, {
    path,
    r: DUCT.r,
    cy: DUCT.cy,
    seed: 41,
    mat: 'metal',
    ceiling: DUCT.ceiling,
    halfWidth: DUCT.halfW,
    glow: [
      { end: 'start', color: ENDS[0].glow, peak: 0.45, reach: 0.9 },
      { end: 'end', color: ENDS[1].glow, peak: 0.6, reach: 1.2 },
    ],
    color: CONN_KA_LOOK.liner,
    bedColor: CONN_KA_LOOK.bed,
    seams: 0.9,
    tag: 'duct',
  });

  // ---- Each end: louvres across the duct (the koban's grille hanging open, the alley vent's slats), the bore a hand past
  // them (shaded, never black), a plug so nobody walks out, a light behind them aimed back down the duct.
  ENDS.forEach((e, i) => {
    const q = i === 0 ? (path[0] as { p: [number, number]; yaw: number }) : (path[path.length - 1] as { p: [number, number]; yaw: number });
    const out = i === 0 ? q.yaw + Math.PI : q.yaw;
    const dx = Math.sin(out);
    const dz = Math.cos(out);
    const gx = q.p[0] + dx * 0.05;
    const gz = q.p[1] + dz * 0.05;
    for (let b = 0; b < 5; b++) {
      const y = 0.04 + b * 0.05;
      const half = Math.sqrt(Math.max(0, DUCT.r * DUCT.r - (y - DUCT.cy) * (y - DUCT.cy))) - 0.01;
      pb.box('metal', 0x8a9298, [2 * half, 0.008, 0.035], { at: [gx, y, gz], rot: [i === 0 ? 0.25 : 0.55, out, 0] });
    }
    const ring = new THREE.TorusGeometry(DUCT.r - 0.004, 0.01, 4, 24);
    pb.add('metal', 0x7a8288, ring, { at: [gx, DUCT.cy, gz], rot: [0, out, 0] });
    const cap = new THREE.CircleGeometry(DUCT.r, 24);
    const from = pb.parts.length;
    pb.add('metal', 0x5a646a, cap, { at: [q.p[0] + dx * 0.22, DUCT.cy, q.p[1] + dz * 0.22], rot: [0, out + Math.PI, 0] });
    pb.shade(from, () => 0.5);
    k.solid([gx - 0.25, -0.05, gz - 0.25], [gx + 0.25, 0.4, gz + 0.25], 'metal', 0, { draw: false, tag: 'duct_plug' });
    const l = new THREE.SpotLight(e.color, e.cd, 2.2, 0.45, 0.85, 1.3);
    l.position.set(q.p[0] + dx * 0.14, DUCT.cy + 0.05, q.p[1] + dz * 0.14);
    l.target.position.set(q.p[0] - dx * 1.2, 0.02, q.p[1] - dz * 1.2);
    l.castShadow = false;
    root.add(l, l.target);
    practicals.push({ light: l, lightBase: e.cd, minOn: 1 });
  });
  // Faint cool fills under the crown (render only), so the jog reads between the two ends.
  for (const u of [0.35, 0.7]) {
    const mid = pathPointAt(path, total * u);
    const f = new THREE.PointLight(0x9ab4d0, 0.7, 1.6, 1.0);
    f.position.set(mid[0], DUCT.cy + 0.1, mid[1]);
    f.userData['noLight'] = true;
    root.add(f);
  }

  // ---- Lint along the bed's middle, a leaf blown in from the alley, a fastener, small things.
  for (let s = 0.4; s < total - 0.4; s += 0.25) {
    const p = pathPointAt(path, s);
    const i = Math.max(0, path.findIndex((q) => q.s >= s));
    const yaw = (path[i] as { yaw: number }).yaw;
    pb.box('dust', 0x3a3e40, [0.06, 0.0012, 0.18], { at: [p[0] + Math.cos(yaw) * 0.03, 0.0015, p[1] - Math.sin(yaw) * 0.03], rot: [0, yaw + 0.1, 0] });
  }
  {
    const p = pathPointAt(path, 3.2);
    pb.box('cloth', 0x6a5a2a, [0.05, 0.002, 0.07], { at: [p[0] + 0.05, 0.002, p[1]], rot: [0, 0.7, 0.05] });
  }
  const smalls: Placement[] = [];
  for (const [s, id, side] of [[0.9, 'bottle_cap', 0.05], [1.8, 'cigarette_butt', -0.05], [2.6, 'coin', 0.04], [3.7, 'pull_tab', -0.05], [4.2, 'cigarette_butt', 0.05]] as const) {
    const p = pathPointAt(path, s);
    const i = Math.max(0, path.findIndex((q) => q.s >= s));
    const yaw = (path[i] as { yaw: number }).yaw;
    smalls.push({ id, pos: [p[0] + Math.cos(yaw) * side, 0.002, p[1] - Math.sin(yaw) * side], yaw: s * 2 });
  }
  const batch = new PropBatch(propKit, { origin: [-3, -3], cell: 20 });
  batch.placeAll(smalls);
  const props = batch.build();
  root.add(props.group);
  disposers.push(() => props.dispose());

  await ctx.slice?.();
  // ---- The ground round the duct (colliders only): no free space for the camera outside it.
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
  solidGround(k, { min: [mnx - 0.6, -0.4, mnz - 0.6], max: [mxx + 0.6, 0.7, mxz + 0.6], cell: 0.1, margin: 0.02, open: pathCapsules(path, DUCT.cy, DUCT.r + 0.01) });

  const geos = pb.build();
  for (const [mat, geo] of geos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && mat !== 'haze';
    m.receiveShadow = true;
    m.name = `conn_ka_${mat}`;
    root.add(m);
  }

  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(KOBAN_ALLEY_ANCHORS())) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const mid = pathPointAt(path, total / 2);
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    duct: pose([pathPointAt(path, 0.3)[0], 0.14, pathPointAt(path, 0.3)[1]], [mid[0], 0.1, mid[1]]),
  };

  const floorHalf = Math.sqrt(DUCT.r * DUCT.r - DUCT.cy * DUCT.cy) - 0.006;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  const cameraGuide = (f: [number, number, number], facing: number): number | null => {
    if (f[1] > DUCT.ceiling) return null;
    const near = pathNearest(path, f[0], f[2]);
    if (near.d > 0.2) return null;
    const back = wrap(near.yaw + Math.PI);
    const off = (a: number): number => Math.abs(wrap(a - facing));
    return off(near.yaw) <= off(back) ? near.yaw : back;
  };
  const tubeAt = (f: [number, number, number], behind?: { yaw: number; dist: number }): { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null => {
    if (f[1] > DUCT.ceiling) return null;
    const near = pathNearest(path, f[0], f[2]);
    if (near.d > 0.2) return null;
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
    exposureBoost: CONN_KA_LOOK.exposureBoost,
    aoScale: CONN_KA_LOOK.aoScale,
    look: CONN_KA_LOOK.look,
    practicals,
    shadow: { center: new THREE.Vector3(mid[0], 0.3, mid[1]), halfSize: 3, follow: true },
    groundY: 0,
    debugCommand: (cmd) => {
      if (cmd !== 'connectorLayout') return undefined;
      return { id: ID, length: +total.toFixed(3), duct: DUCT, colliders: k.colliders.length, smalls: smalls.length, drawn: [...geos.keys()] };
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos.values()) g.dispose();
      propKit.dispose();
    },
  };
}

export const connKobanAlley: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
