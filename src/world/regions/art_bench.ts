import * as THREE from 'three';
import { COSMETIC_MAKERS, RatAnimator, RatModel, RAT_VARIANTS, type RatVariantId } from '../../actors/rat';
import { CatModel } from '../../actors/cat/catModel';
import { namedPose } from '../../actors/cat/catPoses';
import type { CatLook } from '../../actors/cat/catLook';
import { CrowModel } from '../../actors/crow/crowModel';
import { perchPose } from '../../actors/crow/crowPose';
import { assets, getTexture, releaseTexture } from '../../assets/registry';
import { Image_IDS, Texture_IDS, type ImageId, type TextureId } from '../../assets/ids.generated';
import { DECAL_MATERIALS, materialFor, type PropSpec } from '../../data/materials';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { wallSconce } from '../prefabs/lamp';
import { makeDecalMaterial } from '../prefabs/decals';
import type { Practical } from '../../render/materials';
import { BenchOverlay, type ImageRef } from '../artBench/overlay';
import {
  BACKDROP,
  DECAL_SPOT,
  FRAME_POSE,
  LOOKS,
  OVERVIEW_SHOTS,
  PORTRAIT_VARIANT,
  PORTRAIT_CROW,
  PORTRAIT_CAT,
  PROP_SPOT,
  RAT_SPOT,
  RAT_VIEWS,
  SKY_PARAPET,
  SKY_POSES,
  STAGE,
  TEXTURE_POSES,
  WARDROBE_ICONS,
  groundDecalPose,
  iconRole,
  kindOfId,
  propPose,
  shotName,
  splitView,
  viewsFor,
  wallDecalPose,
  wallDecalY,
  type LookName,
  type Pose,
} from '../artBench/plan';
import { speakerName } from '../../ui/dialogue/subtitles';

/**
 * art_bench: a debug region (not part of the story) that shows every delivered image the way the game uses it, under
 * the game's own lighting looks. The stage is a room corner (4 x 4 m floor patch, wall along the back edge) lit by the
 * normal lighting rig plus two wall sconces. `debug.region('artBench', {id, view?, look?})` frames one asset and
 * returns when it is drawn; `{cmd: 'plan'}` lists every shot. See VERIFY.md, "Art bench".
 */

const NIGHT_SURFACES = { floor: 'tex_asphalt_wet', wall: 'tex_sewer_brick_wet' } as const satisfies Record<string, TextureId>;
const SPEC_LINE = 'Keep your head down. The shipment moves at midnight.';

interface FrameResult {
  ok: boolean;
  id?: string;
  view?: string;
  look?: LookName;
  shot?: string;
  error?: string;
}

async function build(ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'art_bench';
  const stageGeos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const baseKit = new SurfaceKit();
  const H = STAGE.half;
  let overlay: BenchOverlay | null = null;
  const ui = (): BenchOverlay => (overlay ??= new BenchOverlay());

  // ---- Fixed parts: the ground around the patch and two wall sconces on the back wall.
  const groundMat = baseKit.surface({ color: 0x343840, roughness: 0.95 });
  const groundGeo = new THREE.PlaneGeometry(60, 60);
  stageGeos.push(groundGeo);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.012;
  ground.receiveShadow = true;
  root.add(ground);

  for (const x of [-1.5, 1.5]) {
    const lamp = wallSconce(baseKit, { pos: [x, 1.7, STAGE.wallZ + 0.01], yaw: 0, intensity: 4.5, distance: 9, minOn: 0.08 });
    root.add(lamp.group);
    practicals.push(...lamp.practicals);
    stageGeos.push(...lamp.geos);
  }

  // A bare sodium bulb hanging over the middle of the patch (out of every shot) so the floor is lit like a street lamp pool.
  {
    const bulbMat = baseKit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: 0xffb061, emissiveIntensity: 3 }));
    const bulbGeo = new THREE.SphereGeometry(0.04, 10, 8);
    stageGeos.push(bulbGeo);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(0, 2.9, 0.4);
    const light = new THREE.PointLight(0xffb061, 18, 12, 1.6);
    light.position.copy(bulb.position);
    root.add(bulb, light);
    practicals.push({ light, lightBase: 18, material: bulbMat, emissiveBase: 3, minOn: 0.08 });
  }

  // ---- Stage surfaces (floor patch and wall), rebuilt when the textures change.
  let surfaceKit: SurfaceKit | null = null;
  let floorMesh: THREE.Mesh | null = null;
  let wallMesh: THREE.Mesh | null = null;
  let surfaceKey = '';
  const surfaceTextures: THREE.Texture[] = [];
  const setSurfaces = (floorId: TextureId, wallId: TextureId, wallHeight: number = STAGE.wallHeight): void => {
    const key = `${floorId}|${wallId}|${wallHeight}`;
    if (key === surfaceKey) return;
    surfaceKey = key;
    for (const m of [floorMesh, wallMesh]) {
      if (!m) continue;
      root.remove(m);
      m.geometry.dispose();
    }
    surfaceKit?.dispose();
    surfaceKit = new SurfaceKit();
    surfaceTextures.length = 0;
    const floorMat = surfaceKit.surface({ texture: floorId });
    const wallMat = surfaceKit.surface({ texture: wallId });
    for (const mat of [floorMat, wallMat]) if (mat.map) surfaceTextures.push(mat.map);
    const fg = tiledBox(2 * H, 0.2, 2 * H, tileForMaterial(floorMat));
    floorMesh = new THREE.Mesh(fg, floorMat);
    floorMesh.position.set(0, -0.1, 0);
    floorMesh.receiveShadow = true;
    const wg = tiledBox(2 * H, wallHeight, 0.15, tileForMaterial(wallMat));
    wallMesh = new THREE.Mesh(wg, wallMat);
    wallMesh.position.set(0, wallHeight / 2, STAGE.wallZ - 0.075);
    wallMesh.receiveShadow = true; // no cast: the key light grazes the wall face and shadow acne shows up as a dot grid
    root.add(floorMesh, wallMesh);
  };

  // ---- Movable parts: prop, decals, backdrop, rat.
  const propGroup = new THREE.Group();
  const decalGroup = new THREE.Group();
  const backdropGroup = new THREE.Group();
  root.add(propGroup, decalGroup, backdropGroup);
  let propKit: SurfaceKit | null = null;
  const propGeos: THREE.BufferGeometry[] = [];
  const decalMats: THREE.Material[] = [];
  const decalGeos: THREE.BufferGeometry[] = [];
  const decalIds: ImageId[] = [];
  let backdropMat: THREE.MeshBasicMaterial | null = null;
  let backdropId: ImageId | null = null;

  const clearProp = (): void => {
    propGroup.clear();
    propGeos.forEach((g) => g.dispose());
    propGeos.length = 0;
    propKit?.dispose();
    propKit = null;
  };
  const clearDecals = (): void => {
    decalGroup.clear();
    decalGeos.forEach((g) => g.dispose());
    decalGeos.length = 0;
    decalMats.forEach((m) => m.dispose());
    decalMats.length = 0;
    decalIds.forEach((id) => releaseTexture(id));
    decalIds.length = 0;
  };
  const clearBackdrop = (): void => {
    backdropGroup.clear();
    backdropMat?.dispose();
    backdropMat = null;
    if (backdropId) releaseTexture(backdropId);
    backdropId = null;
  };

  /** Scales UVs of a geometry so one repeat covers `tile` meters over a face of u x v meters. */
  const scaleUV = (g: THREE.BufferGeometry, u: number, v: number, tile: number): void => {
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (u / tile), uv.getY(i) * (v / tile));
    uv.needsUpdate = true;
  };

  const buildProp = (id: TextureId, spec: PropSpec): void => {
    clearProp();
    propKit = new SurfaceKit();
    const mat = propKit.surface({ texture: id });
    const tile = materialFor(id).tile;
    const [sx, sy, sz] = spec.size;
    let geo: THREE.BufferGeometry;
    let y = sy / 2;
    switch (spec.kind) {
      case 'pipe': {
        geo = new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 20, 1);
        scaleUV(geo, Math.PI * sx, sy, tile);
        break;
      }
      case 'sack': {
        geo = new THREE.SphereGeometry(0.5, 20, 14);
        geo.scale(sx, sy, sz);
        scaleUV(geo, Math.PI * sx, Math.PI * sy * 0.5, tile);
        break;
      }
      default:
        geo = tiledBox(sx, sy, sz, tile);
        y = sy / 2;
    }
    propGeos.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(PROP_SPOT[0], y, PROP_SPOT[1]);
    mesh.rotation.y = spec.kind === 'mat' ? 0 : 0.5;
    mesh.castShadow = mesh.receiveShadow = true;
    propGroup.add(mesh);
  };

  const addDecal = (id: ImageId, x: number, z: number, onWallY?: number, yaw = 0): void => {
    const spec = DECAL_MATERIALS[id];
    const size = spec?.size ?? 0.3;
    const tex = getTexture(id);
    decalIds.push(id);
    const mat = makeDecalMaterial(id, tex);
    decalMats.push(mat);
    const geo = new THREE.PlaneGeometry(size, size);
    decalGeos.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    if (onWallY === undefined) {
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = yaw;
      mesh.position.set(x, 0.002, z);
    } else {
      mesh.position.set(x, onWallY, STAGE.wallZ + 0.002);
    }
    decalGroup.add(mesh);
  };

  const buildBackdrop = (id: ImageId): void => {
    clearBackdrop();
    backdropId = id;
    const tex = getTexture(id);
    backdropMat = new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: true });
    const w = BACKDROP.width;
    const h = w / BACKDROP.aspect;
    const geo = new THREE.PlaneGeometry(w, h);
    stageGeos.push(geo);
    const m = new THREE.Mesh(geo, backdropMat);
    m.position.set(0, BACKDROP.bottomY + h / 2, BACKDROP.z);
    backdropGroup.add(m);
  };

  // ---- The reference rat (Haru by default; a character variant for portrait comparisons).
  let rat: { model: RatModel; anim: RatAnimator; variant: RatVariantId } | null = null;
  const clearRat = (): void => {
    if (!rat) return;
    root.remove(rat.model.object);
    rat.model.dispose();
    rat = null;
  };
  const showRat = (variant: RatVariantId, x: number, z: number, yaw: number): RatModel => {
    if (!rat || rat.variant !== variant) {
      clearRat();
      const model = new RatModel(variant);
      rat = { model, anim: new RatAnimator(model, 0), variant };
      root.add(model.object);
    }
    const m = rat.model;
    m.object.visible = true;
    m.object.position.set(x, 0, z);
    m.object.rotation.y = yaw;
    for (let i = 0; i < 90; i++) rat.anim.update(1 / 60, { speed: 0, forced: 'idle' });
    m.object.updateMatrixWorld(true);
    return m;
  };
  const hideRat = (): void => {
    if (rat) rat.model.object.visible = false;
    clearCrow();
    clearCat();
  };
  // P4-006: a crow beside a crow's portrait (Karasu), standing on the floor at the rat's spot, three quarters to the camera.
  let crow: CrowModel | null = null;
  const clearCrow = (): void => {
    crow?.dispose();
    crow = null;
  };
  const showCrow = (look: 'crow' | 'karasu'): void => {
    clearCrow();
    crow = new CrowModel(look, { castShadow: true });
    crow.object.position.set(RAT_SPOT[0], crow.footLift, RAT_SPOT[1]);
    crow.object.rotation.set(0, 0.5, 0);
    crow.apply(perchPose(0.6));
    root.add(crow.object);
    crow.object.updateMatrixWorld(true);
    const s = crow.scale;
    pose = { pos: [RAT_SPOT[0] - 0.08 * s, 0.2 * s, RAT_SPOT[1] + 0.95 * s], target: [RAT_SPOT[0] - 0.14 * s, 0.17 * s, RAT_SPOT[1]] };
  };

  // P7-109: a cat beside a cat's portrait (Shiro, the kit, the market cat): standing awake at the rat's spot, three quarters to the camera.
  let cat: CatModel | null = null;
  const clearCat = (): void => {
    cat?.object.removeFromParent();
    cat?.dispose();
    cat = null;
  };
  const showCat = (look: CatLook): CatModel => {
    clearCat();
    const m = new CatModel({ look });
    m.apply(namedPose('awake'));
    m.object.position.set(RAT_SPOT[0], 0, RAT_SPOT[1]);
    m.object.rotation.set(0, 0.5, 0);
    root.add(m.object);
    m.object.updateMatrixWorld(true);
    cat = m;
    const s = m.look.scale;
    pose = { pos: [RAT_SPOT[0] - 0.1 * s, 0.2 * s, RAT_SPOT[1] + 1.1 * s], target: [RAT_SPOT[0] - 0.2 * s, 0.17 * s, RAT_SPOT[1]] };
    return m;
  };

  // ---- Camera.
  let pose: Pose = TEXTURE_POSES['floor_rat'] as Pose;
  const focus = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const cameraRig = (camera: THREE.PerspectiveCamera): boolean => {
    camera.position.set(...pose.pos);
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    camera.near = 0.01;
    camera.updateProjectionMatrix();
    return true;
  };
  const lightFocus = (): { feet: THREE.Vector3; toCamera: THREE.Vector3 } => {
    focus.set(pose.target[0], 0, pose.target[2]);
    toCam.set(pose.pos[0] - focus.x, 0, pose.pos[2] - focus.z);
    return { feet: focus, toCamera: toCam };
  };

  // ---- Helpers for commands.
  const frames = (n: number): Promise<void> =>
    new Promise((resolve) => {
      const step = (k: number): void => {
        if (k <= 0) resolve();
        else requestAnimationFrame(() => step(k - 1));
      };
      step(n);
    });
  const waitTextures = async (extra: THREE.Texture[] = []): Promise<void> => {
    const list = [...surfaceTextures, ...extra];
    for (const m of [propGroup, decalGroup, backdropGroup]) {
      m.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (mat?.map) list.push(mat.map);
        if (mat?.normalMap) list.push(mat.normalMap);
      });
    }
    const t0 = performance.now();
    while (performance.now() - t0 < 4000 && list.some((t) => !(t.image as unknown))) await new Promise((r) => setTimeout(r, 30));
  };
  const ref = (id: string): ImageRef => ({ id, url: assets.getImageUrl(id) });
  const deliveredIcons = (pred: (id: string) => boolean): ImageRef[] => assets.deliveredImages('icon').filter((e) => pred(e.id)).map((e) => ref(e.id));

  const resetStage = (): void => {
    overlay?.reset();
    clearProp();
    clearDecals();
    clearBackdrop();
    hideRat();
  };

  const lookNow = { name: 'night' as LookName };
  const applyLook = (name: LookName): void => {
    lookNow.name = name;
    ctx.setLook?.(LOOKS[name]);
  };

  const idKnown = (id: string): boolean => (Texture_IDS as readonly string[]).includes(id) || (Image_IDS as readonly string[]).includes(id);

  const frame = async (id: string, viewIn: string | undefined, lookIn: string | undefined, normal = 1): Promise<FrameResult> => {
    if (!idKnown(id)) return { ok: false, error: `unknown asset id: ${id}` };
    const kind = kindOfId(id);
    const planned = viewsFor(id);
    const first = planned[0];
    if (!kind || !first) return { ok: false, error: `no bench views for ${id}` };
    const sv = viewIn ? splitView(viewIn) : { base: first.base, look: first.look };
    const look: LookName = (lookIn && lookIn in LOOKS ? (lookIn as LookName) : sv.look) ?? first.look;
    const base = sv.base;
    const view = `${base}_${look}`;
    resetStage();
    let caption = `${id}  ${view}`;
    const o = ui();

    switch (kind) {
      case 'texture': {
        const tid = id as TextureId;
        const m = materialFor(tid);
        const spec = m.prop;
        if (base === 'prop') {
          if (!spec) return { ok: false, error: `${id} has no prop in materials.json` };
          setSurfaces(STAGE.defaultSurface, STAGE.defaultSurface);
          buildProp(tid, spec);
          pose = propPose(spec.size);
          caption += `  on ${spec.label}`;
        } else {
          setSurfaces(tid, tid);
          pose = TEXTURE_POSES[base] ?? (TEXTURE_POSES['floor_rat'] as Pose);
        }
        caption += `  tile ${m.tile} m`;
        break;
      }
      case 'decal': {
        const spec = DECAL_MATERIALS[id];
        const size = spec?.size ?? 0.3;
        if (base === 'wall') {
          setSurfaces(STAGE.defaultSurface, STAGE.defaultSurface);
          const y = wallDecalY(size);
          addDecal(id as ImageId, 0, 0, y);
          pose = wallDecalPose(size, y);
        } else {
          const surface: TextureId = base === 'concrete' ? 'tex_concrete_wet' : 'tex_asphalt_wet';
          setSurfaces(surface, surface);
          addDecal(id as ImageId, DECAL_SPOT[0], DECAL_SPOT[1], undefined, 0.4);
          showRat('haru', -(size / 2 + 0.16), DECAL_SPOT[1] + 0.02, Math.PI / 2 + 0.5);
          pose = groundDecalPose(size);
        }
        caption += `  ${size} m across`;
        break;
      }
      case 'icon':
        await iconFrame(o, id, base);
        caption = `${id}  ${view}`;
        break;
      case 'portrait': {
        const speaker = id.replace(/^portrait_/, '');
        setSurfaces(NIGHT_SURFACES.floor, NIGHT_SURFACES.wall);
        if (base === 'subtitle') {
          showRat('haru', RAT_SPOT[0], RAT_SPOT[1], Math.PI);
          pose = FRAME_POSE;
          o.subtitle(speaker, assets.getImageUrl(id), SPEC_LINE);
        } else {
          const variant = PORTRAIT_VARIANT[id] ?? null;
          const crowLook = PORTRAIT_CROW[id] ?? null;
          const catLook = PORTRAIT_CAT[id] ?? null;
          o.card(ref(id), speakerName(speaker), 150, true);
          if (variant) {
            ratView(variant, 'front');
            caption += `  3D variant ${variant}`;
          } else if (catLook) {
            showCat(catLook);
            caption += `  3D cat ${catLook}`;
          } else if (crowLook) {
            showCrow(crowLook);
            caption += `  3D crow ${crowLook}`;
          } else {
            pose = FRAME_POSE;
            o.note(`${speakerName(speaker)}: no 3D model yet`);
          }
        }
        break;
      }
      case 'keyart':
        if (base === 'card') o.chapterCard(ref(id), id.replace(/^keyart_/, '').replace(/(\d)/, ' $1'), 'Chapter card');
        else o.title(ref(id));
        pose = FRAME_POSE;
        setSurfaces(NIGHT_SURFACES.floor, NIGHT_SURFACES.wall);
        break;
      case 'backdrop': {
        setSurfaces(NIGHT_SURFACES.floor, NIGHT_SURFACES.wall, SKY_PARAPET);
        buildBackdrop(id as ImageId);
        pose = SKY_POSES[base] ?? (SKY_POSES['sky_rat'] as Pose);
        break;
      }
    }
    if (normal !== 1) {
      // Debug: scale every normal map on the stage (0 = flat) to judge what the normal map adds.
      root.traverse((obj) => {
        const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (mat?.normalMap) mat.normalScale.multiplyScalar(normal);
      });
      caption += `  normal x${normal}`;
    }
    o.label(caption);
    applyLook(look); // also re-applies wetness to the materials made above
    await waitTextures();
    await o.ready();
    await frames(3);
    return { ok: true, id, view, look, shot: shotName(id, view) };
  };

  /** Camera on the rat (variant) from one of the RAT_VIEWS, with the target shifted so the rat sits right of the card. */
  const ratView = (variant: RatVariantId, viewName: string, cosmetics?: (m: RatModel) => void): void => {
    const m = showRat(variant, RAT_SPOT[0], RAT_SPOT[1], 0);
    cosmetics?.(m);
    const v = RAT_VIEWS[viewName] ?? (RAT_VIEWS['front'] as (typeof RAT_VIEWS)[string]);
    const k = Math.pow(RAT_VARIANTS[variant].scale, 0.85);
    const shift = 0.075 * k;
    pose = {
      pos: [RAT_SPOT[0] + v.offset[0] * k - shift, v.offset[1] * k, RAT_SPOT[1] + v.offset[2] * k],
      target: [RAT_SPOT[0] + v.look[0] * k - shift, v.look[1] * k, RAT_SPOT[1] + v.look[2] * k],
    };
  };

  const iconFrame = async (o: BenchOverlay, id: string, base: string): Promise<void> => {
    setSurfaces(NIGHT_SURFACES.floor, NIGHT_SURFACES.wall);
    const role = iconRole(id);
    if (base === 'hud') {
      showRat('haru', RAT_SPOT[0], RAT_SPOT[1], Math.PI);
      pose = FRAME_POSE;
      const hudIds = deliveredIcons((i) => iconRole(i) === 'hud' || iconRole(i) === 'gadget').filter((r) => r.id !== id);
      o.hud(ref(id), hudIds);
    } else if (base === 'grid') {
      showRat('haru', RAT_SPOT[0] + 0.5, RAT_SPOT[1], Math.PI);
      pose = FRAME_POSE;
      const family = deliveredIcons((i) => iconRole(i) === role);
      o.grid(role === 'dish' ? 'Dishes' : 'Gadgets', ref(id), family);
    } else {
      const entry = WARDROBE_ICONS[id];
      const cos = entry?.cosmetic ?? null;
      ratView('haru', entry?.frame ?? 'body', (m) => {
        if (!cos) return;
        const made = COSMETIC_MAKERS[cos.id]();
        m.setCosmetic(cos.slot, made);
      });
      o.card(ref(id), id.replace(/^icon_/, '').replace(/_/g, ' '));
      if (!cos) o.note('no 3D item yet');
      else o.note(`3D: ${cos.id} on ${cos.slot}`);
    }
  };

  const decalSheet = async (look: LookName): Promise<FrameResult> => {
    resetStage();
    setSurfaces('tex_asphalt_wet', 'tex_concrete_wet');
    const ids = assets.deliveredImages('decal').map((e) => e.id as ImageId);
    const ground = ids.filter((i) => DECAL_MATERIALS[i]?.surface !== 'wall');
    const wall = ids.filter((i) => DECAL_MATERIALS[i]?.surface === 'wall');
    ground.forEach((id, i) => addDecal(id, -1.6 + (i % 4) * 1.05, 1.0 - Math.floor(i / 4) * 0.9, undefined, i * 0.7));
    let wx = -1.4;
    for (const id of wall) {
      const size = DECAL_MATERIALS[id]?.size ?? 0.3;
      addDecal(id, wx, 0, wallDecalY(size));
      wx += 1.3;
    }
    showRat('haru', 0.2, 1.9, Math.PI);
    pose = { pos: [0, 1.25, 2.5], target: [0, 0, 0.1] };
    const o = ui();
    o.label('all decals at real size on wet asphalt, rat for scale');
    applyLook(look);
    await waitTextures();
    await frames(3);
    return { ok: true, look, shot: `art_decals_sheet_${look}` };
  };

  // ---- The debug command.
  const debugCommand = (cmd: string, args: unknown): unknown => {
    if (cmd !== 'artBench') return undefined;
    const a = (args ?? {}) as { cmd?: string; id?: string; view?: string; look?: string; normal?: number };
    if (a.cmd === 'plan') {
      const ids = [...Texture_IDS, ...Image_IDS] as string[];
      return {
        items: ids.map((id) => ({
          id,
          kind: kindOfId(id),
          delivered: assets.hasFile(id as ImageId),
          views: viewsFor(id).map((v) => ({ ...v, shot: shotName(id, v.view) })),
        })),
        overview: OVERVIEW_SHOTS,
      };
    }
    if (a.cmd === 'decalSheet') return decalSheet((a.look && a.look in LOOKS ? a.look : 'night') as LookName);
    if (!a.id) return { ok: false, error: 'artBench needs {id} or {cmd: "plan"}' } satisfies FrameResult;
    return frame(a.id, a.view, a.look, a.normal);
  };

  // Start on the default stage so `loadRegion('art_bench')` shows something readable.
  setSurfaces(STAGE.defaultSurface, STAGE.defaultSurface);
  pose = TEXTURE_POSES['floor_rat'] as Pose;

  const cameraPoses: Record<string, CameraPose> = {
    floor_rat: TEXTURE_POSES['floor_rat'] as Pose,
    floor_high: TEXTURE_POSES['floor_high'] as Pose,
    wall_rat: TEXTURE_POSES['wall_rat'] as Pose,
    wall_high: TEXTURE_POSES['wall_high'] as Pose,
  };

  return {
    id: 'art_bench',
    root,
    colliders: [],
    anchors: { start: { pos: new THREE.Vector3(0, 0, 1.9), yaw: Math.PI } },
    cameraPoses,
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, -0.5), halfSize: 5 },
    groundY: 0,
    cameraRig,
    lightFocus,
    // P2B-005: the stills judge delivered art, so no screen space AO on them unless `?benchao=1` asks for it.
    ao: typeof location !== 'undefined' && new URLSearchParams(location.search).get('benchao') === '1',
    debugCommand,
    update: (_t, dt) => {
      if (rat?.model.object.visible) rat.anim.update(Math.min(dt, 0.05), { speed: 0, forced: 'idle' });
    },
    dispose: () => {
      overlay?.destroy();
      clearProp();
      clearDecals();
      clearBackdrop();
      clearRat();
      clearCrow();
      clearCat();
      for (const m of [floorMesh, wallMesh]) m?.geometry.dispose();
      surfaceKit?.dispose();
      baseKit.dispose();
      stageGeos.forEach((g) => g.dispose());
    },
  };
}

export const artBench: RegionModule = {
  id: 'art_bench',
  build: (ctx) => build(ctx),
};
