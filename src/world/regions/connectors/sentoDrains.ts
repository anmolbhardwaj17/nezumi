import * as THREE from 'three';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import type { Practical } from '../../../render/materials';
import type { RegionLook } from '../../../render/look';
import { addBakeFill, litMaterial, type BakeFill } from '../../../render/bakeData';
import type { BakeLookTweak } from '../../../render/bake';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import type { Placement } from '../../prefabs/placement';
import type { V3 } from '../../prefabs/parts';
import { castsShadow } from '../../prefabs/propMats';
import { ConnectorKit, pathCapsules, pathNearest, pathPointAt, pipeRun, solidGround } from '../../prefabs/connectors/kit';
import { ENDS, PIPE, PIPE_PATH, pipeLength, SENTO_DRAINS_ANCHORS } from './sentoDrainsLayout';

/**
 * conn_sento_drains (P5-013): the old outflow pipe from the sento's sump down to the storm drains' first reach (layout in
 * `sentoDrainsLayout.ts`, pieces from the connector kit). One clear way, no guards: a damp S of iron pipe with a grate at each
 * end, the boiler room's warm light behind one, the drains' cold light behind the other. Look numbers from conn_den_kitchen's
 * (P2B-023): dark teal liner and grade, the far end's light is the goal.
 */
const ID = 'conn_sento_drains';
export const CONN_SD_LOOK = {
  exposureBoost: 2.3,
  aoScale: 1.5,
  look: { envScale: 0.6, fogColor: 0x0a1a1c, vignette: 0.55 } satisfies RegionLook,
  bake: { bounceGain: 40, bouncePow: 2.6, aoPow: 2.8 } satisfies BakeLookTweak,
  liner: 0xa6c8cc,
  bed: 0x7a8682,
} as const;

async function build(ctx: BuildContext, _variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const k = new ConnectorKit();
  const pb = k.pb;
  const propKit = new PropKit();
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const path = PIPE_PATH();
  const total = pipeLength();

  pipeRun(k, {
    path,
    r: PIPE.r,
    cy: PIPE.cy,
    seed: 23,
    ceiling: PIPE.ceiling,
    halfWidth: PIPE.halfW,
    glow: [
      { end: 'start', color: (ENDS[0] as { glow: number }).glow, peak: 0.5, reach: 1.0 },
      { end: 'end', color: (ENDS[1] as { glow: number }).glow, peak: 0.55, reach: 1.2 },
    ],
    color: CONN_SD_LOOK.liner,
    bedColor: CONN_SD_LOOK.bed,
    tag: 'pipe',
  });

  // ---- Each end: a grate of iron bars across the pipe (the sump's, the reach's outflow), the liner closing a little past it,
  // a plug so nobody walks out, a light behind the bars.
  const lights: THREE.SpotLight[] = [];
  ENDS.forEach((e, i) => {
    const q = i === 0 ? (path[0] as { p: [number, number]; yaw: number }) : (path[path.length - 1] as { p: [number, number]; yaw: number });
    const out = i === 0 ? q.yaw + Math.PI : q.yaw;
    const dx = Math.sin(out);
    const dz = Math.cos(out);
    const gx = q.p[0] + dx * 0.04;
    const gz = q.p[1] + dz * 0.04;
    // The bars: vertical rods across the bore and a ring.
    for (let b = -3; b <= 3; b++) {
      const u = b * 0.05;
      const half = Math.sqrt(Math.max(0, PIPE.r * PIPE.r - u * u));
      pb.cyl('rust', 0x3e3a36, 0.006, 0.006, 2 * half, { at: [gx + Math.cos(out) * u, PIPE.cy, gz - Math.sin(out) * u] }, 6);
    }
    const ring = new THREE.TorusGeometry(PIPE.r - 0.004, 0.01, 4, 24);
    pb.add('rust', 0x4a3e36, ring, { at: [gx, PIPE.cy, gz], rot: [0, out, 0] });
    // The pipe's bore past the grate: a shaded disc a hand back (never black, never a glow cap).
    const cap = new THREE.CircleGeometry(PIPE.r, 24);
    const from = pb.parts.length;
    pb.add('pipe', 0x6a5444, cap, { at: [q.p[0] + dx * 0.2, PIPE.cy, q.p[1] + dz * 0.2], rot: [0, out + Math.PI, 0] });
    pb.shade(from, () => 0.5);
    k.solid([gx - 0.25, -0.05, gz - 0.25], [gx + 0.25, 0.4, gz + 0.25], 'rust', 0, { draw: false, tag: 'pipe_plug' });
    // The light behind the bars, aimed back down the pipe (a spot: the liner by it outside the cone).
    const l = new THREE.SpotLight(e.color, e.cd, 2.2, 0.42, 0.85, 1.3);
    l.position.set(q.p[0] + dx * 0.12, PIPE.cy + 0.05, q.p[1] + dz * 0.12);
    l.target.position.set(q.p[0] - dx * 1.2, 0.02, q.p[1] - dz * 1.2);
    l.castShadow = false;
    root.add(l, l.target);
    practicals.push({ light: l, lightBase: e.cd, minOn: 1 });
    lights.push(l);
  });
  // Faint cold fills along the middle (render only), so the bends read between the two ends.
  for (const u of [0.33, 0.66]) {
    const mid = pathPointAt(path, total * u);
    const f = new THREE.PointLight(0x8fb4d8, 0.6, 1.6, 1.0);
    f.position.set(mid[0], PIPE.cy + 0.1, mid[1]);
    f.userData['noLight'] = true;
    f.userData['bakeSkip'] = true;
    root.add(f);
  }

  // ---- A trickle down the bed (a dark wet strip), a fallen brick and a rag caught on a joint, small things.
  for (let s = 0.3; s < total - 0.3; s += 0.2) {
    const p = pathPointAt(path, s);
    const i = Math.max(0, path.findIndex((q) => q.s >= s));
    const yaw = (path[i] as { yaw: number }).yaw;
    pb.box('dust', 0x10161a, [0.05, 0.0012, 0.21], { at: [p[0] + Math.cos(yaw) * 0.02, 0.0015, p[1] - Math.sin(yaw) * 0.02], rot: [0, yaw, 0] });
  }
  {
    const p = pathPointAt(path, 1.3);
    pb.box('clay', 0x8a7e70, [0.09, 0.04, 0.05], { at: [p[0] - 0.08, 0.02, p[1]], rot: [0, 0.6, 0.05] });
    k.solid([p[0] - 0.13, 0, p[1] - 0.04], [p[0] - 0.03, 0.04, p[1] + 0.04], 'clay', 0, { draw: false, tag: 'pipe_brick', surface: 'concrete' });
    const r = pathPointAt(path, 4.4);
    pb.box('cloth', 0x5b5a2e, [0.07, 0.003, 0.11], { at: [r[0] + 0.05, 0.002, r[1]], rot: [0, 0.4, 0.04] });
  }
  const smalls: Placement[] = [];
  for (const [s, id, side, tint] of [[0.8, 'bottle_cap', 0.06, 0xc04030], [1.9, 'cigarette_butt', -0.05, undefined], [2.9, 'pull_tab', 0.04, undefined], [4.0, 'bottle_cap', -0.06, 0x4a8a4a], [5.2, 'cigarette_butt', 0.05, undefined], [6.6, 'coin', -0.04, undefined], [7.6, 'bottle_cap', 0.05, 0xd8c040]] as const) {
    const p = pathPointAt(path, s);
    const i = Math.max(0, path.findIndex((q) => q.s >= s));
    const yaw = (path[i] as { yaw: number }).yaw;
    smalls.push({ id, pos: [p[0] + Math.cos(yaw) * side, 0.002, p[1] - Math.sin(yaw) * side], yaw: s * 2, ...(tint !== undefined ? { tint } : {}) });
  }
  const batch = new PropBatch(propKit, { origin: [-3, -3], cell: 20 });
  batch.placeAll(smalls);
  const props = batch.build();
  root.add(props.group);
  disposers.push(() => props.dispose());

  await ctx.slice?.();
  // ---- The ground round the pipe (colliders only): no free space for the camera outside it.
  let mnx = Infinity, mnz = Infinity, mxx = -Infinity, mxz = -Infinity;
  for (const q of path) {
    mnx = Math.min(mnx, q.p[0]);
    mxx = Math.max(mxx, q.p[0]);
    mnz = Math.min(mnz, q.p[1]);
    mxz = Math.max(mxz, q.p[1]);
  }
  solidGround(k, { min: [mnx - 0.6, -0.4, mnz - 0.6], max: [mxx + 0.6, 0.7, mxz + 0.6], cell: 0.1, margin: 0.02, open: pathCapsules(path, PIPE.cy, PIPE.r + 0.01) });

  // ---- Merge the drawn parts by surface (bake targets as conn_den_kitchen's).
  const geos = pb.build();
  for (const [mat, geo] of geos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && mat !== 'haze';
    m.receiveShadow = true;
    m.name = `conn_sd_${mat}`;
    if (litMaterial(m.material) && !(m.material as THREE.Material).transparent && mat !== 'glue' && mat !== 'glass') m.userData['bake'] = 'target';
    root.add(m);
  }
  const TEAL = 0x5fc8c0;
  const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
    [[pathPointAt(path, 0.5)[0], 0.15, pathPointAt(path, 0.5)[1]], { color: 0xff9a50, intensity: 0.9, distance: 0.9, decay: 1.7 }],
    [[pathPointAt(path, total * 0.33)[0], 0.15, pathPointAt(path, total * 0.33)[1]], { color: TEAL, intensity: 0.8, distance: 1.0, decay: 1.7 }],
    [[pathPointAt(path, total * 0.66)[0], 0.15, pathPointAt(path, total * 0.66)[1]], { color: TEAL, intensity: 0.8, distance: 1.0, decay: 1.7 }],
    [[pathPointAt(path, total - 0.5)[0], 0.15, pathPointAt(path, total - 0.5)[1]], { color: 0x9fc8e8, intensity: 1.0, distance: 1.0, decay: 1.7 }],
  ];
  for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'conn_bake_fill');

  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(SENTO_DRAINS_ANCHORS())) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const mid = pathPointAt(path, total / 2);
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    pipe: pose([pathPointAt(path, 0.3)[0], 0.14, pathPointAt(path, 0.3)[1]], [mid[0], 0.1, mid[1]]),
  };

  const floorHalf = Math.sqrt(PIPE.r * PIPE.r - PIPE.cy * PIPE.cy) - 0.006;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  const cameraGuide = (f: [number, number, number], facing: number): number | null => {
    if (f[1] > PIPE.ceiling) return null;
    const near = pathNearest(path, f[0], f[2]);
    if (near.d > 0.2) return null;
    const back = wrap(near.yaw + Math.PI);
    const off = (a: number): number => Math.abs(wrap(a - facing));
    return off(near.yaw) <= off(back) ? near.yaw : back;
  };
  const tubeAt = (f: [number, number, number], behind?: { yaw: number; dist: number }): { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null => {
    if (f[1] > PIPE.ceiling) return null;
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
    exposureBoost: CONN_SD_LOOK.exposureBoost,
    aoScale: CONN_SD_LOOK.aoScale,
    look: CONN_SD_LOOK.look,
    bakeLook: CONN_SD_LOOK.bake,
    practicals,
    shadow: { center: new THREE.Vector3(mid[0], 0.3, mid[1]), halfSize: 3, follow: true },
    groundY: 0,
    debugCommand: (cmd) => {
      if (cmd !== 'connectorLayout') return undefined;
      return { id: ID, length: +total.toFixed(3), pipe: PIPE, colliders: k.colliders.length, smalls: smalls.length, lights: lights.length, drawn: [...geos.keys()] };
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos.values()) g.dispose();
      propKit.dispose();
    },
  };
}

export const connSentoDrains: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
