import * as THREE from 'three';
import { RatAnimator, RatModel } from '../../actors/rat';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { propCost, type PropCost } from '../../debug/propCost';
import { PREFABS } from '../prefabs/library';
import type { PrefabDef } from '../prefabs/library/types';
import { PropKit } from '../prefabs/propKit';
import { PartBuilder } from '../prefabs/parts';
import { PropBatch, type BatchResult } from '../prefabs/batch';
import { placementColliders } from '../prefabs/placement';
import { SHOTENGAI_PREFABS } from './shotengai/props';
import { DEN_PREFABS } from './den/props';
import { KITCHEN_PREFABS } from './ramen_kitchen/props';
import { BACK_ALLEY_PREFABS } from './back_alley/props';
import { GD_DRESS_PREFABS } from './gadoshita/dressing';
import type { BuildContext, BuiltRegion, RegionModule, RegionPhysicsApi } from '../region';

/**
 * prop_studio (P7-234 prop audit, debug region, never used by missions): every prefab of every registry (the shared
 * library and the den, kitchen, arcade, alley and gadoshita dressing sets) shown one at a time on a neutral grey studio floor under a soft
 * white sky light, with the rat beside it for scale. Debug commands (`debug.region(cmd, args)`):
 *   studioList                 every prefab id with its family, source, used by regions and measured size
 *   studioShow {id, view}      shows one prefab; `view: 'rat'` (camera at the rat's eye, 7 cm up, close) or 'game'
 *                              (the follow camera's height and distance, the whole prop in frame). Returns its cost:
 *                              triangles, draws (one per surface), shadow draws, materials, textures and MB.
 *   studioRow {id, n, view}    P7-257: `n` placements of one prefab through `PropBatch` as a region places them: a back
 *                              row of n (instanced) and a front row of 3 (merged), framed at the rat's eye. Returns the
 *                              draws of each row and of one plain placement (placed variety must not add draws).
 * The cost numbers come from `src/debug/propCost.ts`, the same counter the in region `propIsolate` command uses.
 */

const SOURCES: Array<[string, readonly PrefabDef[]]> = [
  ['library', PREFABS],
  ['den', DEN_PREFABS],
  ['ramen_kitchen', KITCHEN_PREFABS],
  ['shotengai', SHOTENGAI_PREFABS],
  ['back_alley', BACK_ALLEY_PREFABS],
  ['gadoshita', GD_DRESS_PREFABS],
];
const FOV = 62;

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'prop_studio';
  const kit = new PropKit();
  const sourceOf = new Map<string, string>();
  for (const [src, defs] of SOURCES) {
    if (src !== 'library') kit.register(defs.filter((d) => !sourceOf.has(d.id)));
    for (const d of defs) if (!sourceOf.has(d.id)) sourceOf.set(d.id, src);
  }
  const ids = [...sourceOf.keys()];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // ---- Stage: a grey floor and a grey dome (unlit, no fog), a soft white sky light.
  const floorGeo = new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x75787c, roughness: 0.92, metalness: 0 });
  geos.push(floorGeo);
  mats.push(floorMat);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  floor.name = 'studio_floor';
  root.add(floor);
  const domeGeo = new THREE.SphereGeometry(32, 32, 16);
  const domeMat = new THREE.MeshBasicMaterial({ color: 0x5b5e62, side: THREE.BackSide, fog: false });
  geos.push(domeGeo);
  mats.push(domeMat);
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.name = 'studio_dome';
  root.add(dome);
  const sky = new THREE.HemisphereLight(0xe8eef4, 0x4a4640, 1.25);
  sky.name = 'studio_sky';
  const key = new THREE.DirectionalLight(0xfff8f0, 1.7);
  key.name = 'studio_key';
  key.position.set(-2.2, 4.2, 3.4);
  key.target.position.set(0, 0.3, 0);
  root.add(sky, key, key.target);

  // ---- The rat for scale.
  const rat = new RatModel('haru');
  const ratAnim = new RatAnimator(rat, 0);
  root.add(rat.object);
  const placeRat = (x: number, z: number, yaw: number): void => {
    rat.object.position.set(x, 0, z);
    rat.object.rotation.y = yaw;
    for (let i = 0; i < 60; i++) ratAnim.update(1 / 60, { speed: 0, forced: 'idle' });
    rat.object.updateMatrixWorld(true);
  };

  // ---- P7-287: the shown prop's colliders go into the physics world, so the follow fill and rim see it as the game's lights
  // see a prop (the rig's clearance rays: the fill dims and the rim backs off a face the rat stands at). With only the floor
  // colliding, the fill burned a round hot spot into a deep prop's door (kit_counter_b) and the rim lit kit_counter_a from
  // inside.
  const PROP_TAG = 'studio_prop';
  let phys: RegionPhysicsApi | null = null;
  const setPropColliders = (id: string | null): void => {
    if (!phys) return;
    phys.removeStatics(PROP_TAG);
    if (!id) return;
    const own = placementColliders({ id, pos: [0, 0, 0] }, { tag: PROP_TAG }, (k) => kit.def(k));
    if (own.length) phys.addStatics(own);
    else {
      const b = kit.prefab(id).bounds;
      phys.addStatics([boxFromBounds([b.min.x, Math.max(0, b.min.y), b.min.z], [b.max.x, Math.max(0.01, b.max.y), b.max.z], { tag: PROP_TAG, surface: 'wood' })]);
    }
  };

  // ---- The props, built on first show.
  const objects = new Map<string, THREE.Group>();
  let current: THREE.Group | null = null;
  const pose = { pos: new THREE.Vector3(1.2, 0.6, 1.8), target: new THREE.Vector3(0, 0.3, 0), focus: new THREE.Vector3(0, 0, 0) };
  const focus = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  let aspect = 16 / 9;

  const sizeOf = (id: string): { size: THREE.Vector3; centre: THREE.Vector3; bounds: THREE.Box3 } => {
    const b = kit.prefab(id).bounds;
    return { size: b.getSize(new THREE.Vector3()), centre: b.getCenter(new THREE.Vector3()), bounds: b };
  };

  const frames = (n: number): Promise<void> =>
    new Promise((resolve) => {
      const step = (k: number): void => (k <= 0 ? resolve() : void requestAnimationFrame(() => step(k - 1)));
      step(n);
    });

  const show = async (id: string, view: 'rat' | 'game'): Promise<unknown> => {
    if (!sourceOf.has(id)) return { ok: false, error: `unknown prefab: ${id}` };
    if (current) current.visible = false;
    for (const r of rows.splice(0)) {
      r.group.removeFromParent();
      r.dispose();
    }
    let obj = objects.get(id);
    if (!obj) {
      obj = kit.object(id);
      // P7-302: a prefab whose placements always carry a colour on some surfaces (a lighter's body) shows the row's sample tint.
      const tinted = kit.def(id).tintSurfaces;
      if (tinted) {
        const t = new THREE.Color(0xd8433a);
        for (const child of obj.children) {
          const m = child as THREE.Mesh;
          if (!tinted.some((s) => m.material === kit.material(s))) continue;
          const g = m.geometry.clone();
          const col = g.getAttribute('color') as THREE.BufferAttribute;
          for (let i = 0; i < col.count; i++) col.setXYZ(i, col.getX(i) * t.r, col.getY(i) * t.g, col.getZ(i) * t.b);
          geos.push(g);
          m.geometry = g;
        }
      }
      // P7-301: the parts the region adds beside the prefab on their own (`PrefabDef.studio`: the awning's swaying valance).
      const extra = kit.def(id).studio;
      if (extra) {
        const b = new PartBuilder();
        extra(b);
        for (const [mat, geo] of b.build()) {
          geos.push(geo);
          const m = new THREE.Mesh(geo, kit.material(mat));
          m.receiveShadow = true;
          obj.add(m);
        }
      }
      objects.set(id, obj);
      root.add(obj);
    }
    obj.visible = true;
    current = obj;
    setPropColliders(id);
    const { size, centre, bounds } = sizeOf(id);
    const tan = Math.tan(((FOV / 2) * Math.PI) / 180);
    const half = Math.hypot(size.x / 2, size.z / 2);
    // Camera from the front right (props face +z), three quarters, so the silhouette and the bevels read.
    const dir = new THREE.Vector3(0.55, 0, 1).normalize();
    let dist: number;
    let camY: number;
    let tgtY: number;
    if (view === 'rat') {
      dist = Math.max(half + 0.12, Math.min(1.3, Math.max(size.x, size.y, size.z) * 0.8 + 0.15), 0.2);
      camY = 0.07;
      tgtY = Math.min(size.y * 0.45, 0.5);
    } else {
      const fit = Math.max(size.y / (2 * tan), Math.max(size.x, size.z) / (2 * tan * aspect));
      dist = Math.max(0.75, fit * 1.35 + half);
      camY = Math.max(0.32, Math.min(size.y * 0.65, 1.5));
      tgtY = size.y * 0.45;
    }
    pose.target.set(centre.x, bounds.min.y + tgtY, centre.z);
    pose.pos.set(centre.x + dir.x * dist, camY, centre.z + dir.z * dist);
    // P7-304: the follow fill and rim stand at the prop's face toward the camera, as in play they stand at the rat, outside
    // every prop: at the footprint's middle the fill sat just in front of a deep prop's face (a counter's door) and burned a
    // white hot spot into it.
    const front = Math.abs(dir.x) * (size.x / 2) + Math.abs(dir.z) * (size.z / 2);
    pose.focus.set(centre.x + dir.x * front, 0, centre.z + dir.z * front);
    placeRat(bounds.min.x - 0.13, bounds.max.z - Math.min(0.08, size.z * 0.3), 0.6);
    await frames(4);
    const pad = 0.005;
    const cost: PropCost = propCost(obj, { min: [bounds.min.x - pad, bounds.min.y - pad, bounds.min.z - pad], max: [bounds.max.x + pad, bounds.max.y + pad, bounds.max.z + pad] });
    const def = kit.def(id);
    return { ok: true, id, label: def.label, family: def.family, source: sourceOf.get(id), usedBy: def.usedBy, size: [size.x, size.y, size.z].map((v) => +v.toFixed(3)), view, cost };
  };

  // ---- P7-257: a row of placements through the batch (the cans' per placement designs).
  const rows: BatchResult[] = [];
  const row = async (id: string, n: number, view: 'rat' | 'game'): Promise<unknown> => {
    if (!sourceOf.has(id)) return { ok: false, error: `unknown prefab: ${id}` };
    if (current) current.visible = false;
    current = null;
    setPropColliders(null);
    for (const r of rows.splice(0)) {
      r.group.removeFromParent();
      r.dispose();
    }
    const { size } = sizeOf(id);
    const step = Math.max(size.x, size.z) + 0.04;
    const make = (count: number, z: number, opts: { instanceMin?: number }): BatchResult => {
      const b = new PropBatch(kit, { cell: 40, origin: [-20, -20], ...opts });
      for (let i = 0; i < count; i++) b.place({ id, pos: [(i - (count - 1) / 2) * step, 0, z], yaw: i * 0.9, tint: 0xd8433a });
      const r = b.build();
      root.add(r.group);
      rows.push(r);
      return r;
    };
    const back = make(n, -0.12, {});
    const front = make(3, 0.06, { instanceMin: 99 });
    const plain = new PropBatch(kit, { cell: 40, origin: [-20, -20] }).place({ id, pos: [0, 0, 0] }).build();
    plain.dispose();
    const span = n * step;
    pose.target.set(0, size.y * 0.5, -0.04);
    pose.focus.set(pose.target.x, 0, pose.target.z);
    if (view === 'rat') pose.pos.set(0.05, Math.max(0.07, size.y * 0.75), span * 0.62 + 0.15);
    else pose.pos.set(0.15, Math.max(0.45, span * 0.5), span * 0.8 + 0.3);
    placeRat(-span / 2 - 0.12, 0.08, 0.6);
    await frames(4);
    return { ok: true, id, n, step, draws: { back: back.stats.meshes, front: front.stats.meshes, single: plain.stats.meshes }, instanced: back.stats.instancedMeshes, merged: front.stats.mergedMeshes };
  };

  const list = (): unknown =>
    ids.map((id) => {
      const d = kit.def(id);
      return { id, label: d.label, family: d.family, source: sourceOf.get(id), usedBy: d.usedBy };
    });

  const debugCommand = (cmd: string, args: unknown): unknown => {
    const a = (args ?? {}) as { id?: string; view?: 'rat' | 'game'; n?: number };
    if (cmd === 'studioList') return list();
    if (cmd === 'studioRow') return a.id ? row(a.id, Math.max(1, Math.min(24, a.n ?? 8)), a.view === 'game' ? 'game' : 'rat') : { ok: false, error: 'studioRow needs {id}' };
    if (cmd === 'studioShow') return a.id ? show(a.id, a.view === 'rat' ? 'rat' : 'game') : { ok: false, error: 'studioShow needs {id}' };
    return undefined;
  };

  const cameraRig = (camera: THREE.PerspectiveCamera): boolean => {
    camera.position.copy(pose.pos);
    camera.lookAt(pose.target);
    camera.near = 0.01;
    camera.fov = FOV;
    camera.updateProjectionMatrix();
    aspect = camera.aspect;
    return true;
  };
  const lightFocus = (): { feet: THREE.Vector3; toCamera: THREE.Vector3 } => {
    focus.copy(pose.focus);
    toCam.set(pose.pos.x - focus.x, 0, pose.pos.z - focus.z);
    return { feet: focus, toCamera: toCam };
  };
  const colliders: ColliderDesc[] = [boxFromBounds([-30, -0.4, -30], [30, 0, 30], { tag: 'studio_floor', surface: 'concrete' })];

  return {
    id: 'prop_studio',
    root,
    colliders,
    anchors: {},
    cameraPoses: {},
    env: 'interior',
    practicals: [],
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 3 },
    groundY: 0,
    cameraRig,
    lightFocus,
    onPhysics: (api) => {
      phys = api;
    },
    debugCommand,
    update: (_t, dt) => ratAnim.update(Math.min(dt, 0.05), { speed: 0, forced: 'idle' }),
    dispose: () => {
      for (const r of rows.splice(0)) r.dispose();
      rat.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      kit.dispose();
    },
  };
}

export const propStudio: RegionModule = {
  id: 'prop_studio',
  build: (ctx) => build(ctx),
};
