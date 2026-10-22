import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RatAnimator, RatModel } from '../../actors/rat';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import { tileForMaterial, tileOf, SurfaceKit } from '../prefabs/geom';
import { wallSconce } from '../prefabs/lamp';
import { PREFABS, prefabDef, type PrefabFamily } from '../prefabs/library';
import { PartBuilder } from '../prefabs/parts';
import { PropBatch, type BatchResult } from '../prefabs/batch';
import { DecalBatch } from '../prefabs/decals';
import { PropKit } from '../prefabs/propKit';
import { layoutGallery, type GalleryLayout, type GalleryRow, type GallerySlot } from '../prefabs/galleryLayout';
import { scatter, splitScatter } from '../prefabs/scatter';
import type { Placement } from '../prefabs/placement';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule } from '../region';
import { floorSlab, holedSlab, OPENING_PREFABS, openingDef, openingShape, wallSlab } from '../prefabs/openings';

/**
 * prefab_gallery: a debug region (not story) that lays every prefab of the library out at real scale, three rows by
 * size (large at the back, small at the front), with a 10 cm ruler on the floor, a rat for scale and a seeded
 * small-detail scatter field in front. Everything is placed through PropBatch (merged and instanced), so its draw
 * call count shows what the batching buys. Debug commands (`debug.region(cmd, args)`):
 *   overview                      all rows, labels on every prop
 *   frame {id, view?}             one prop, rat beside it, camera at rat height (`view: 'high'` for a look down)
 *   frameGroup {family?, ids?, part?}   a run of props (the small row comes in parts)
 *   scatter                       the debris field
 *   labels {mode}                 'all' | 'framed' | 'none'
 *   info                          measured sizes, batch statistics, draw call estimate
 *   openings                      the openings bay (P2-048): every opening prefab on its own cut wall and floor
 *   frame {id: 'open_*'}          one opening at rat height, rat beside it
 */

const TINTS: Record<string, number> = { bottle_cap: 0xe2382b, can_drink: 0x3a9aa0, coin: 0xdfe3ea, rubber_band: 0xe0c08c };
const FAMILY_ORDER: PrefabFamily[] = ['utility', 'container', 'masonry', 'furniture', 'vehicle', 'trap', 'small'];
const SCATTER_SEED = 'prefab_gallery_scatter';
/**
 * P4-042: the batch cells start at the room's min corner, so the whole gallery is one 40 m cell. With cells at world 0 the
 * rows straddled x 0 and z 0 and every surface was cut into up to four meshes (each drawn again in the shadow pass).
 */
const BATCH_ORIGIN: [number, number] = [-15, -12];
/** Free standing hosts for the holes gnawed right through something: an old board and a chipboard partition. */
const PANEL_HOSTS: Record<string, { depth: number; h: number }> = {
  open_hole_board: { depth: 0.03, h: 0.5 },
  open_hole_partition: { depth: 0.2, h: 0.55 },
};

interface LabelRef {
  el: HTMLElement;
  at: THREE.Vector3;
  id: string;
  row: GalleryRow;
}

/** DOM labels over the 3D view. Without a document (vitest, Node) every method is a no-op, so the region still builds. */
class GalleryOverlay {
  private readonly root: HTMLDivElement | null;
  private readonly style: HTMLStyleElement | null;
  private readonly caption: HTMLDivElement | null;
  private labels: LabelRef[] = [];
  private mode: 'all' | 'framed' | 'none' = 'all';
  private framed = new Set<string>();
  private readonly v = new THREE.Vector3();

  constructor() {
    if (typeof document === 'undefined') {
      this.root = this.style = this.caption = null;
      return;
    }
    this.style = document.createElement('style');
    this.style.textContent = `
#prefab-gallery { position: fixed; inset: 0; pointer-events: none; z-index: 40; font-family: var(--font-ui, sans-serif); color: #e8e0d0; }
#prefab-gallery .pg-label { position: absolute; transform: translate(-50%, 0); white-space: nowrap; padding: 1px 5px; font: 11px/1.25 ui-monospace, Menlo, monospace; background: rgba(11,14,20,0.82); border: 1px solid rgba(232,224,208,0.28); }
#prefab-gallery .pg-label.vert { writing-mode: vertical-rl; transform: translate(-50%, 0) rotate(180deg); padding: 4px 1px; font-size: 10px; }
#prefab-gallery .pg-label.above { transform: translate(-50%, -100%) rotate(180deg); }
#prefab-gallery .pg-label.framed { border-color: #ff9e3d; color: #ffd9a8; font-size: 13px; }
#prefab-gallery .pg-caption { position: absolute; top: 8px; left: 8px; padding: 3px 8px; font: 12px/1.3 ui-monospace, Menlo, monospace; background: rgba(11,14,20,0.88); border: 1px solid rgba(46,230,214,0.45); color: #e8e0d0; max-width: 62%; }
`;
    document.head.appendChild(this.style);
    this.root = document.createElement('div');
    this.root.id = 'prefab-gallery';
    this.caption = document.createElement('div');
    this.caption.className = 'pg-caption';
    this.root.appendChild(this.caption);
    document.body.appendChild(this.root);
  }

  setLabels(refs: Array<Omit<LabelRef, 'el'> & { text: string }>): void {
    const root = this.root;
    if (!root) return;
    for (const l of this.labels) l.el.remove();
    this.labels = refs.map((r) => {
      const el = document.createElement('div');
      el.className = 'pg-label';
      el.textContent = r.text;
      root.appendChild(el);
      return { el, at: r.at, id: r.id, row: r.row };
    });
  }

  setCaption(text: string): void {
    if (this.caption) this.caption.textContent = text;
  }

  setMode(mode: 'all' | 'framed' | 'none', framed: Iterable<string> = []): void {
    this.mode = mode;
    this.framed = new Set(framed);
  }

  update(camera: THREE.PerspectiveCamera): void {
    if (!this.root) return;
    const w = window.innerWidth, h = window.innerHeight;
    camera.updateMatrixWorld();
    for (const l of this.labels) {
      const framed = this.framed.has(l.id);
      const show = this.mode === 'all' ? true : this.mode === 'framed' ? framed : false;
      if (!show) {
        l.el.style.display = 'none';
        continue;
      }
      this.v.copy(l.at).project(camera);
      if (this.v.z > 1 || this.v.z < -1 || Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05) {
        l.el.style.display = 'none';
        continue;
      }
      l.el.style.display = 'block';
      l.el.classList.toggle('framed', framed);
      l.el.classList.toggle('vert', this.mode === 'all');
      // Large props carry their label above them (against the wall); small ones sit lower than the medium row's.
      const above = this.mode === 'all' && l.row === 'large';
      l.el.classList.toggle('above', above);
      l.el.style.left = `${((this.v.x + 1) / 2) * w}px`;
      const drop = this.mode === 'all' && l.row === 'small' ? 26 : 4;
      l.el.style.top = `${((1 - this.v.y) / 2) * h + (above ? -4 : drop)}px`;
    }
  }

  destroy(): void {
    this.root?.remove();
    this.style?.remove();
  }
}

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'prefab_gallery';
  const baseKit = new SurfaceKit();
  const kit = new PropKit().register(OPENING_PREFABS);
  const practicals: Practical[] = [];
  const stageGeos: THREE.BufferGeometry[] = [];
  const results: BatchResult[] = [];
  const decalResults: Array<{ dispose(): void }> = [];

  // ---- Layout from the measured geometry of every prefab.
  const layout: GalleryLayout = layoutGallery(
    FAMILY_ORDER.flatMap((f) => PREFABS.filter((p) => p.family === f)).map((def) => {
      const b = kit.prefab(def.id).bounds;
      const size = b.getSize(new THREE.Vector3());
      const c = b.getCenter(new THREE.Vector3());
      return { id: def.id, size: [size.x, size.y, size.z] as [number, number, number], center: [c.x, c.z] as [number, number] };
    }),
  );
  const slotOf = new Map<string, GallerySlot>(layout.slots.map((s) => [s.id, s]));

  // ---- Stage: concrete floor, brick wall at the back, two wall lamps and three hanging bulbs.
  // The openings bay (P2-048) sits on the right of the rows: wall openings cut into the back wall, pits into the floor.
  const wallZ = layout.zBack - 1.1;
  const bay = OPENING_PREFABS.map((d, i) => {
    const wallIdx = OPENING_PREFABS.filter((o) => o.mount === 'wall').indexOf(d);
    const floorIdx = OPENING_PREFABS.filter((o) => o.mount !== 'wall').indexOf(d);
    const x = d.mount === 'wall' ? 5.5 + wallIdx * 0.95 : 6.0 + floorIdx * 1.3;
    // Holes gnawed right through a board or a partition stand in their own free standing panel (a fitting host), a
    // few cm in front of the brick wall (P2-048 attempt 2).
    const panel = PANEL_HOSTS[d.id];
    const z = d.mount === 'wall' ? (panel ? wallZ + panel.depth + 0.04 : wallZ) : wallZ + 0.95;
    return { id: d.id, mount: d.mount, x, z, i, panel };
  });
  const floorMat = baseKit.surface({ texture: 'tex_concrete_wet' });
  const floorGeo = holedSlab(floorSlab(-15, 15, -10, 10, -0.4, 0, bay.filter((o) => o.mount === 'floor').map((o) => ({ x: o.x, z: o.z, outline: openingShape(o.id).cut })), tileForMaterial(floorMat)));
  stageGeos.push(floorGeo);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  root.add(floor);
  const wallMat = baseKit.surface({ texture: 'tex_sewer_brick_wet' });
  // The wall's visual starts 3 cm under the floor: the openings' sills sink 1.5 cm below it (no face on the floor plane).
  const wallGeo = holedSlab(wallSlab([-15, -0.03, wallZ - 0.3], [15, 4, wallZ], '+z', bay.filter((o) => o.mount === 'wall' && !o.panel).map((o) => ({ x: o.x, z: wallZ, y: 0, outline: openingShape(o.id).cut })), tileForMaterial(wallMat)));
  stageGeos.push(wallGeo);
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.receiveShadow = true; // no cast: the key light grazes it and acne shows as a dot grid
  root.add(wall);
  // The plastered hole needs a plastered wall: a cream plaster skin 1 cm thick over the brick round it, cut the same way.
  const plasterHole = bay.find((o) => o.id === 'open_hole_plaster');
  if (plasterHole) {
    plasterHole.z = wallZ + 0.01;
    const plasterMat = baseKit.surface({ texture: 'tex_concrete_wet', tint: 0xe8e0d0, wet: false });
    const skin = holedSlab({ facing: '+z', face: wallZ + 0.01, s0: plasterHole.x - 0.42, s1: plasterHole.x + 0.42, t0: -0.03, t1: 0.7, depth: 0.01, tile: tileForMaterial(plasterMat), holes: [{ s: plasterHole.x, t: 0, outline: openingShape('open_hole_plaster').cut }] });
    stageGeos.push(skin);
    const skinMesh = new THREE.Mesh(skin, plasterMat);
    skinMesh.receiveShadow = true;
    root.add(skinMesh);
  }
  // Both panels are one mesh in one wood surface (old board, chipboard) and cast no shadow: the overview stays under its
  // draw call budget.
  const panelGeos = bay.filter((o) => o.panel).map((o) => holedSlab({ facing: '+z', face: o.z, s0: o.x - 0.38, s1: o.x + 0.38, t0: -0.03, t1: o.panel?.h ?? 0.5, depth: o.panel?.depth ?? 0.03, tile: tileOf('tex_wood_old'), holes: [{ s: o.x, t: 0, outline: openingShape(o.id).cut }] }));
  if (panelGeos.length) {
    const merged = panelGeos.length === 1 ? (panelGeos[0] as THREE.BufferGeometry) : mergeGeometries(panelGeos, false);
    if (panelGeos.length > 1) panelGeos.forEach((g) => g.dispose());
    if (merged) {
      stageGeos.push(merged);
      const m = new THREE.Mesh(merged, baseKit.surface({ texture: 'tex_wood_old', tint: 0xb8a890 }));
      m.receiveShadow = true;
      root.add(m);
    }
  }
  // The next room behind the bay: what a hole gnawed right through the wall looks into (a dim brick wall).
  const backGeo = new THREE.PlaneGeometry(9, 1.2);
  stageGeos.push(backGeo);
  const backWall = new THREE.Mesh(backGeo, baseKit.surface({ texture: 'tex_sewer_brick_wet', tint: 0x6a5a50 }));
  backWall.position.set(9.3, 0.6, wallZ - 0.9);
  root.add(backWall);
  for (const x of [-4.2, 0, 4.2, 7.6, 11.2]) {
    const lamp = wallSconce(baseKit, { pos: [x, 2.1, wallZ + 0.01], yaw: 0, intensity: 5, distance: 11, minOn: 0.08 });
    root.add(lamp.group);
    practicals.push(...lamp.practicals);
    stageGeos.push(...lamp.geos);
  }
  const bulbMat = baseKit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: 0xffb061, emissiveIntensity: 3 }));
  const bulbGeo = new THREE.SphereGeometry(0.05, 10, 8);
  stageGeos.push(bulbGeo);
  const zMid = (layout.zBack + layout.zFront) / 2;
  for (const x of [-3.2, 3.2]) {
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(x, 2.6, zMid + 1.5);
    const light = new THREE.PointLight(0xffb061, 14, 11, 1.6);
    light.position.copy(bulb.position);
    root.add(bulb, light);
    practicals.push({ light, lightBase: 14, minOn: 0.08 });
  }
  practicals.push({ material: bulbMat, emissiveBase: 3, minOn: 0.08 });

  // ---- Ruler: a yellow tape along the front edge, ticks every 10 cm, 50 cm and 1 m.
  const rulerZ = layout.zFront + 0.45;
  {
    const b = new PartBuilder();
    b.box('paint', 0xf2c14e, [10.2, 0.0012, 0.012], { at: [0, 0.0006, rulerZ] });
    for (let i = -50; i <= 50; i++) {
      const long = i % 10 === 0, mid = i % 5 === 0;
      b.box('paint', 0xf2c14e, [long ? 0.008 : 0.004, 0.0012, long ? 0.1 : mid ? 0.06 : 0.035], { at: [i * 0.1, 0.0006, rulerZ - (long ? 0.05 : mid ? 0.03 : 0.0175)] });
    }
    for (const [mat, geo] of b.build()) {
      stageGeos.push(geo);
      const m = new THREE.Mesh(geo, kit.material(mat));
      m.receiveShadow = true;
      root.add(m);
    }
  }

  // ---- The props: one batch for everything (merged per surface, so 45 props cost a few dozen draws).
  const colliders: ColliderDesc[] = [boxFromBounds([-15, -0.4, -12], [15, 0, 10], { tag: 'gallery_floor', surface: 'concrete' })];
  const propBatch = new PropBatch(kit, { cell: 40, tag: 'gallery', origin: BATCH_ORIGIN });
  for (const s of layout.slots) {
    const p: Placement = { id: s.id, pos: [s.origin[0], 0, s.origin[1]] };
    const tint = TINTS[s.id];
    if (tint !== undefined) p.tint = tint;
    propBatch.place(p);
  }
  for (const o of bay) propBatch.place({ id: o.id, pos: [o.x, 0, o.z] });
  const propBuilt = propBatch.build();
  results.push(propBuilt);
  root.add(propBuilt.group);
  colliders.push(...propBuilt.colliders);

  // ---- Seeded scatter field: the small-detail rule, instanced.
  const scatterGroup = new THREE.Group();
  scatterGroup.name = 'scatter';
  const scatterArea = { min: [-4.6, layout.zFront + 0.9] as [number, number], max: [4.6, layout.zFront + 2.7] as [number, number] };
  const items = scatter({ seed: SCATTER_SEED, area: scatterArea, theme: 'street', y: 0 });
  const split = splitScatter(items);
  const scatterBatch = new PropBatch(kit, { cell: 40, origin: BATCH_ORIGIN });
  scatterBatch.placeAll(split.props);
  const scatterBuilt = scatterBatch.build();
  results.push(scatterBuilt);
  scatterGroup.add(scatterBuilt.group);
  const decalBatch = new DecalBatch(40, BATCH_ORIGIN);
  decalBatch.addAll(split.decals.map((d) => ({ id: d.id, pos: d.pos, yaw: d.yaw, scale: d.scale })));
  const decalBuilt = decalBatch.build();
  decalResults.push(decalBuilt);
  scatterGroup.add(decalBuilt.group);
  root.add(scatterGroup);

  // ---- The rat for scale.
  const rat = new RatModel('haru');
  const ratAnim = new RatAnimator(rat, 0);
  root.add(rat.object);
  const placeRat = (x: number, z: number, yaw: number): void => {
    rat.object.position.set(x, 0, z);
    rat.object.rotation.y = yaw;
    for (let i = 0; i < 90; i++) ratAnim.update(1 / 60, { speed: 0, forced: 'idle' });
    rat.object.updateMatrixWorld(true);
  };
  placeRat(-0.45, layout.zFront + 0.12, 0.35);

  // ---- Labels.
  const overlay = new GalleryOverlay();
  const cm = (v: number): string => (v >= 0.995 ? `${v.toFixed(2)} m` : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)} cm`);
  const sizeText = (s: GallerySlot): string => `${cm(s.size[0])} x ${cm(s.size[1])} x ${cm(s.size[2])}`;
  const labelPoint = (s: GallerySlot): THREE.Vector3 => new THREE.Vector3(s.x, s.row === 'large' ? s.size[1] : 0, s.z + (s.row === 'large' ? 0 : s.size[2] / 2));
  overlay.setLabels(layout.slots.map((s) => ({ at: labelPoint(s), id: s.id, row: s.row, text: s.id })));

  // ---- Camera.
  const focus = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const overviewPose = (): { pos: [number, number, number]; target: [number, number, number] } => ({
    pos: [0, 1.7, layout.zFront + 3.2],
    target: [0, 0.08, zMid - 0.1],
  });
  let pose = overviewPose();
  let aspect = 16 / 9;
  const cameraRig = (camera: THREE.PerspectiveCamera): boolean => {
    camera.position.set(...pose.pos);
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    camera.near = 0.01;
    camera.updateProjectionMatrix();
    aspect = camera.aspect;
    overlay.update(camera);
    return true;
  };
  const lightFocus = (): { feet: THREE.Vector3; toCamera: THREE.Vector3 } => {
    focus.set(pose.target[0], 0, pose.target[2]);
    toCam.set(pose.pos[0] - focus.x, 0, pose.pos[2] - focus.z);
    return { feet: focus, toCamera: toCam };
  };

  /** The debris field only shows in the overview and its own view, so it never clutters a close-up. */
  const showScatter = (on: boolean): void => {
    scatterGroup.visible = on;
  };

  const frames = (n: number): Promise<void> =>
    new Promise((resolve) => {
      const step = (k: number): void => (k <= 0 ? resolve() : void requestAnimationFrame(() => step(k - 1)));
      step(n);
    });

  const overview = async (): Promise<unknown> => {
    showScatter(true);
    pose = overviewPose();
    placeRat(-0.45, layout.zFront + 0.12, 0.35);
    overlay.setLabels(layout.slots.map((s) => ({ at: labelPoint(s), id: s.id, row: s.row, text: s.id })));
    overlay.setMode('all');
    overlay.setCaption(`prefab library v1: ${layout.slots.length} props at real scale. Rows: large (back), medium, small (front). Ruler ticks: 10 cm, long tick 1 m`);
    await frames(4);
    return { ok: true, props: layout.slots.length };
  };

  const frameSlots = async (slots: GallerySlot[], caption: string, view: 'rat' | 'high' = 'rat'): Promise<unknown> => {
    const first = slots[0];
    if (!first) return { ok: false, error: 'nothing to frame' };
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, h = 0;
    for (const s of slots) {
      x0 = Math.min(x0, s.x - s.size[0] / 2);
      x1 = Math.max(x1, s.x + s.size[0] / 2);
      z0 = Math.min(z0, s.z - s.size[2] / 2);
      z1 = Math.max(z1, s.z + s.size[2] / 2);
      h = Math.max(h, s.size[1]);
    }
    showScatter(false);
    // The farthest row in the group decides the camera: a back row is shot from in front of every row, from higher up.
    const rank = { large: 0, medium: 1, small: 2 } as const;
    const row: GalleryRow = slots.reduce((r, s) => (rank[s.row] < rank[r] ? s.row : r), first.row);
    let ratX: number, ratZ: number;
    if (row === 'small') [ratX, ratZ] = [x0 - 0.14, z1 - 0.02];
    else if (row === 'medium') [ratX, ratZ] = [x0 - 0.06, z1 + 0.2];
    else [ratX, ratZ] = [x0 - 0.1, z1 + 0.22];
    placeRat(ratX, ratZ, row === 'large' ? 0.2 : 0.45);
    const span = x1 - Math.min(x0, ratX) + 0.3;
    const tanH = Math.tan((35 * Math.PI) / 180) * aspect;
    const tanV = Math.tan((35 * Math.PI) / 180);
    const dist = Math.max(0.27, (span / 2 / tanH) * 1.1, (h / 2 / tanV) * 1.15 + 0.1);
    const cx = (Math.min(x0, ratX) - 0.05 + x1) / 2;
    let camY = row === 'small' ? 0.15 + h * 0.3 : row === 'medium' ? Math.max(0.3, 0.15 + h * 0.3) : Math.max(1.15, 0.3 + h * 0.5);
    camY = view === 'high' ? Math.max(0.5, h + 0.4) : Math.min(1.4, camY);
    const tgtY = view === 'high' ? 0.03 : Math.max(0.01, h * (row === 'large' ? 0.4 : 0.3));
    const camZ = z1 + dist;
    pose = { pos: [cx, camY, camZ], target: [cx, tgtY, (z0 + z1) / 2] };
    overlay.setMode('framed', slots.map((s) => s.id));
    overlay.setLabels(
      layout.slots.map((s) => ({ at: new THREE.Vector3(s.x, 0, s.z + s.size[2] / 2), id: s.id, row: s.row, text: slots.length === 1 ? `${s.id}  ${sizeText(s)}` : s.id })),
    );
    overlay.setCaption(caption);
    await frames(4);
    return { ok: true, ids: slots.map((s) => s.id), cameraY: camY, distance: camZ - (z0 + z1) / 2 };
  };

  /** One opening of the bay at rat height, the rat beside it looking in. */
  const frameOpening = async (id: string, view: 'rat' | 'high' | 'close'): Promise<unknown> => {
    const o = bay.find((q) => q.id === id);
    if (!o) return { ok: false, error: `unknown opening: ${id}` };
    showScatter(false);
    const d = openingDef(id);
    if (o.mount === 'wall') {
      const wide = d.size[0] > 0.45;
      const sill = 0;
      if (id === 'open_pipe_gap') {
        placeRat(o.x - 0.25, o.z + 0.12, 1.9);
        pose = view === 'close' ? { pos: [o.x + 0.16, 0.34, o.z + 0.32], target: [o.x, 0.29, o.z - 0.02] } : { pos: [o.x + 0.2, 0.28, o.z + 0.55], target: [o.x, 0.24, o.z] };
        overlay.setMode('none');
        overlay.setCaption(`${id}: ${d.label}. Rat is about 20 cm long.`);
        await frames(4);
        return { ok: true, id, mount: o.mount };
      }
      // The cracked bricks have fallen bricks on the floor in front: the rat stands clear of them, beyond the left one (P2-086).
      if (id === 'open_bricks_cracked') placeRat(o.x - 0.5, o.z + 0.34, 1.75);
      else placeRat(o.x - (wide ? 0.36 : 0.17), o.z + 0.07, 1.9);
      pose = view === 'high'
        ? { pos: [o.x + 0.1, 0.55, o.z + 0.75], target: [o.x, 0.08, o.z] }
        : view === 'close'
          ? wide
            ? { pos: [o.x + 0.06, 0.14, o.z + 0.3], target: [o.x - 0.01, 0.07, o.z - 0.2] }
            : { pos: [o.x + 0.05, 0.075 + sill * 0.8, o.z + 0.2], target: [o.x - 0.01, 0.055 + sill * 0.8, o.z - 0.1] }
          : { pos: [o.x + (wide ? 0.16 : 0.09), wide ? 0.15 : 0.085 + sill * 0.5, o.z + (wide ? 0.75 : 0.36)], target: [o.x - 0.02, wide ? 0.12 : 0.06 + sill * 0.5, o.z - 0.02] };
    } else if (o.mount === 'floor') {
      placeRat(o.x - 0.3, o.z + 0.2, 2.0);
      pose = view === 'close' ? { pos: [o.x + 0.03, 0.3, o.z + 0.14], target: [o.x, -0.2, o.z - 0.02] } : { pos: [o.x + 0.08, view === 'high' ? 0.7 : 0.26, o.z + 0.5], target: [o.x, -0.06, o.z] };
    } else {
      placeRat(o.x - 0.45, o.z + 0.35, 2.4);
      pose = view === 'high' ? { pos: [o.x + 0.2, 0.9, o.z + 1.0], target: [o.x, 0.2, o.z] } : view === 'close' ? { pos: [o.x + 0.05, 0.045, o.z + 0.4], target: [o.x - 0.02, 0.035, o.z] } : { pos: [o.x + 0.18, 0.055, o.z + 0.62], target: [o.x, 0.04, o.z] };
    }
    overlay.setMode('none');
    overlay.setCaption(`${id}: ${d.label}. Rat is about 20 cm long.`);
    await frames(4);
    return { ok: true, id, mount: o.mount };
  };

  const openingsOverview = async (): Promise<unknown> => {
    showScatter(false);
    placeRat(5.3, wallZ + 0.5, 2.6);
    pose = { pos: [7.4, 0.5, wallZ + 2.3], target: [8.6, 0.06, wallZ] };
    overlay.setMode('none');
    overlay.setCaption(`openings (P2-048): ${bay.map((o) => o.id).join(', ')}`);
    await frames(4);
    return { ok: true, ids: bay.map((o) => o.id) };
  };

  const frameId = (id: string, view: 'rat' | 'high' | 'close'): Promise<unknown> => {
    if (id.startsWith('open_')) return frameOpening(id, view);
    const s = slotOf.get(id);
    if (!s) return Promise.resolve({ ok: false, error: `unknown prefab: ${id}` });
    return frameSlots([s], `${id}: ${prefabDef(id).label}. Rat is about 20 cm long.`, view === 'close' ? 'rat' : view);
  };

  const frameGroup = async (a: { family?: PrefabFamily; ids?: string[]; row?: GalleryRow; part?: number; parts?: number }): Promise<unknown> => {
    let slots = layout.slots;
    if (a.ids) slots = slots.filter((s) => a.ids?.includes(s.id));
    else if (a.family) slots = slots.filter((s) => prefabDef(s.id).family === a.family);
    else if (a.row) slots = slots.filter((s) => s.row === a.row);
    slots = [...slots].sort((p, q) => p.row.localeCompare(q.row) || p.x - q.x);
    if (a.parts && a.parts > 1) {
      const per = Math.ceil(slots.length / a.parts);
      slots = slots.slice((a.part ?? 0) * per, (a.part ?? 0) * per + per);
    }
    const tag = a.ids ? 'selection' : a.family ?? a.row ?? 'all';
    return frameSlots(slots, `${tag}${a.parts ? ` ${(a.part ?? 0) + 1}/${a.parts}` : ''}: ${slots.map((s) => s.id).join(', ')}`);
  };

  const frameScatter = async (): Promise<unknown> => {
    showScatter(true);
    placeRat(0.35, scatterArea.max[1] - 0.95, Math.PI - 0.5);
    pose = { pos: [-0.35, 0.12, scatterArea.max[1] - 0.15], target: [0.1, 0.0, scatterArea.min[1] + 0.2] };
    overlay.setMode('none');
    overlay.setCaption(`small-detail scatter, seed "${SCATTER_SEED}": ${items.length} items on ${((scatterArea.max[0] - scatterArea.min[0]) * (scatterArea.max[1] - scatterArea.min[1])).toFixed(1)} m2, theme street`);
    await frames(4);
    return { ok: true, items: items.length };
  };

  const info = (): unknown => {
    const meshes = results.reduce((a, r) => a + r.stats.meshes, 0) + decalBuilt.meshes;
    const naive = results.reduce((a, r) => a + r.stats.naiveMeshes, 0) + decalBatch.count;
    return {
      props: layout.slots.length,
      slots: layout.slots.map((s) => ({ id: s.id, row: s.row, size: s.size, x: s.x, z: s.z })),
      props_batch: propBuilt.stats,
      scatter: { items: items.length, props: split.props.length, decals: split.decals.length, stats: scatterBuilt.stats },
      propMeshes: meshes,
      naiveMeshes: naive,
      colliders: colliders.length,
      triangles: results.reduce((a, r) => a + r.stats.triangles, 0),
    };
  };

  const debugCommand = (cmd: string, args: unknown): unknown => {
    const a = (args ?? {}) as { id?: string; view?: 'rat' | 'high' | 'close'; family?: PrefabFamily; ids?: string[]; row?: GalleryRow; part?: number; parts?: number; mode?: 'all' | 'framed' | 'none' };
    switch (cmd) {
      case 'overview': return overview();
      case 'frame': return a.id ? frameId(a.id, a.view ?? 'rat') : { ok: false, error: 'frame needs {id}' };
      case 'frameGroup': return frameGroup(a);
      case 'scatter': return frameScatter();
      case 'labels': overlay.setMode(a.mode ?? 'all', []); return { ok: true };
      case 'info': return info();
      case 'openings': return openingsOverview();
      default: return undefined;
    }
  };

  // No `default` pose on purpose: a default pose makes the runtime take the camera (manual) and the gallery drives its own.
  const cameraPoses: Record<string, CameraPose> = { overview: overviewPose() };

  return {
    id: 'prefab_gallery',
    root,
    colliders,
    anchors: {},
    cameraPoses,
    // P2-048 attempt 2: the gallery is a windowless brick room; the default street neon env put magenta streaks on the
    // culvert water and the steel cabinet. It reflects a dim interior instead.
    env: 'interior',
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, zMid), halfSize: 6 },
    groundY: 0,
    cameraRig,
    lightFocus,
    debugCommand,
    update: (_t, dt) => ratAnim.update(Math.min(dt, 0.05), { speed: 0, forced: 'idle' }),
    dispose: () => {
      overlay.destroy();
      results.forEach((r) => r.dispose());
      decalResults.forEach((r) => r.dispose());
      rat.dispose();
      stageGeos.forEach((g) => g.dispose());
      kit.dispose();
      baseKit.dispose();
    },
  };
}

export const prefabGallery: RegionModule = {
  id: 'prefab_gallery',
  build: (ctx) => build(ctx),
};
