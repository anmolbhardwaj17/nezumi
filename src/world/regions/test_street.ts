import * as THREE from 'three';
import { createRng } from '../../core/rng';
import { boxFromBounds, type BoxColliderDesc, type ColliderDesc } from '../../physics/colliders';
import { practicalLevel, type Practical } from '../../render/materials';
import { createPuddle } from '../../render/puddle';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { wallSconce } from '../prefabs/lamp';
import { SurfaceKit, tiledBox, tiledPlane } from '../prefabs/geom';
import { buildSign, type SignBuild } from '../prefabs/sign';
import { ensureSignageFonts } from '../signage/draw';
import { TEST_STREET_SIGNS } from './test_street.signs';

/**
 * test_street: a rat-scale slice of a wet Kurohama street used to judge lighting, post and weather. Real meters:
 * a vending machine is 1.8 m, a can is 12 cm, the curb is 14 cm. The back wall is at z = -3.4, the camera starts at
 * rat height near +z looking at the machine.
 */

/** Canvas label for a vending machine front: rows of coloured bottles on a lit white panel. No text. */
function vendingPanelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#e6fbff';
    g.fillRect(0, 0, 256, 512);
    const colors = ['#e2382b', '#2ee6d6', '#ff9e3d', '#ff3d8b', '#5e7a4c', '#f4efe2', '#3a62d6', '#ffd23d'];
    for (let row = 0; row < 4; row++) {
      const y = 28 + row * 112;
      g.fillStyle = 'rgba(20,40,60,0.18)';
      g.fillRect(8, y + 78, 240, 6);
      for (let i = 0; i < 6; i++) {
        const x = 18 + i * 38;
        const col = colors[(row * 3 + i * 5) % colors.length] ?? '#fff';
        g.fillStyle = col;
        g.fillRect(x, y + 22, 24, 56);
        g.fillStyle = '#1a2230';
        g.fillRect(x + 7, y + 6, 10, 18);
        g.fillStyle = 'rgba(255,255,255,0.45)';
        g.fillRect(x + 3, y + 28, 4, 40);
        g.fillStyle = '#f4efe2';
        g.fillRect(x + 4, y + 40, 16, 14);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function canTexture(body: string, band: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = body;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = band;
    g.fillRect(0, 20, 64, 22);
    g.fillStyle = accent;
    g.fillRect(0, 26, 64, 4);
    g.fillRect(8, 6, 14, 10);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 0, 64, 3);
    g.fillRect(0, 61, 64, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/**
 * Static colliders (meters) matching the visuals: road (top at y = 0), sidewalk 14 cm up with its lip, brick walls, an
 * invisible barrier at the open end, the vending machine, cardboard boxes and the cans. Same numbers as `build`.
 */
export function streetColliders(): ColliderDesc[] {
  const c: ColliderDesc[] = [];
  const box = (tag: string, min: [number, number, number], max: [number, number, number], extra: Partial<BoxColliderDesc> = {}): void => {
    c.push(boxFromBounds(min, max, { tag, ...extra }));
  };
  box('road', [-6.2, -0.3, -3.4], [6.2, 0, 7.6], { surface: 'concrete' });
  box('sidewalk', [-6.2, 0, -3.4], [6.2, 0.14, -2.3], { surface: 'concrete' });
  box('curb_lip', [-6.2, 0.1, -2.3], [6.2, 0.14, -2.23], { surface: 'concrete' });
  box('wall_back', [-6.35, 0, -3.7], [6.35, 5, -3.4], { surface: 'concrete' });
  box('wall_left', [-6.35, 0, -3.7], [-6.05, 5, 7.6], { surface: 'concrete' });
  box('wall_right', [6.05, 0, -3.7], [6.35, 5, 7.6], { surface: 'concrete' });
  box('barrier_front', [-6.35, 0, 7.6], [6.35, 3, 7.9]); // the street goes on past z = 7.6; not in the test slice
  box('shutter', [-4.3, 0.14, -3.4], [-1.9, 2.74, -3.34], { surface: 'metal' });
  box('vending_machine', [0.5, 0.14, -3.35], [1.3, 1.94, -2.65], { surface: 'metal' });
  box('cardboard_a', [2.65, 0.14, -3.2], [3.15, 0.54, -2.8], { surface: 'cardboard' });
  box('cardboard_b', [2.65, 0.54, -3.2], [3.05, 0.84, -2.85], { surface: 'cardboard' });
  box('cardboard_c', [3.38, 0.14, -3.05], [3.72, 0.42, -2.75], { surface: 'cardboard', yaw: 0.3 });
  // Cans: standing ones are cylinders (radius 3.3 cm), the two lying ones boxes.
  for (const [x, z] of [[0.38, 1.05], [-0.62, 0.55], [0.75, -0.3]] as const) c.push({ shape: 'cylinder', pos: [x, 0.061, z], halfHeight: 0.061, radius: 0.033, tag: 'can', surface: 'metal' });
  for (const [x, z, yaw] of [[-0.04, 0.95, 1.2], [1.05, 0.35, 2.4]] as const) box('can_lying', [x - 0.061, 0, z - 0.033], [x + 0.061, 0.066, z + 0.033], { yaw, surface: 'metal' });
  return c;
}

async function build(ctx: BuildContext): Promise<BuiltRegion> {
  await ensureSignageFonts();
  const root = new THREE.Group();
  root.name = 'test_street';
  const kit = new SurfaceKit();
  const extraDispose: Array<() => void> = [];
  const practicals: Practical[] = [];
  const rng = createRng(20261006);
  const shadowsOn = ctx.quality.level !== 'low';

  const add = (m: THREE.Object3D, cast = true, receive = true): void => {
    m.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = cast;
        o.receiveShadow = receive;
      }
    });
    root.add(m);
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, tile = 0.5): THREE.Mesh => {
    const m = new THREE.Mesh(tiledBox(w, h, d, tile), mat);
    m.position.set(x, y, z);
    return m;
  };

  // Ground: wet asphalt road, concrete sidewalk with a 14 cm curb, brick back wall.
  const asphalt = kit.surface({ texture: 'tex_asphalt_wet', tint: 0xb4bac4, roughness: 0.92, wet: { wetRoughness: 0.6, darken: 0.5, envBoost: 1.1 } });
  const road = new THREE.Mesh(tiledPlane(16, 14, 0.6), asphalt);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, 0.6);
  add(road, false, true);

  const concrete = kit.surface({ texture: 'tex_concrete_wet', roughness: 0.9, wet: { wetRoughness: 0.5, darken: 0.6, envBoost: 1.3 } });
  add(box(16, 0.14, 1.1, concrete, 0, 0.07, -2.85, 0.9));
  // Curb face lip, slightly lighter, so the step reads from rat height.
  const lip = kit.surface({ texture: 'tex_concrete_wet', roughness: 0.8, tint: 0xb4b8bf, wet: { wetRoughness: 0.35, darken: 0.65, envBoost: 1.8 } });
  add(box(16, 0.04, 0.07, lip, 0, 0.12, -2.265, 0.4));

  const brick = kit.surface({ texture: 'tex_sewer_brick_wet', roughness: 0.88, wet: { wetRoughness: 0.7, darken: 0.7, envBoost: 0.7 } });
  add(box(16, 5, 0.3, brick, 0, 2.5, -3.55, 1.1));
  add(box(0.3, 5, 14, brick, -6.2, 2.5, 0.6, 1.1));
  add(box(0.3, 5, 14, brick, 6.2, 2.5, 0.6, 1.1));

  // Shutter section on the wall.
  const shutter = kit.surface({ texture: 'tex_corrugated_metal', roughness: 0.55, metalness: 0.5, wet: { wetRoughness: 0.3, darken: 0.7, envBoost: 1.5 } });
  add(box(2.4, 2.6, 0.06, shutter, -3.1, 1.44, -3.37, 0.6));

  // Rusty drain pipe up the wall.
  const rust = kit.surface({ texture: 'tex_metal_rust', roughness: 0.7, metalness: 0.4, wet: { wetRoughness: 0.4, darken: 0.65, envBoost: 1.4 } });
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 4.6, 14), rust);
  pipe.position.set(2.15, 2.45, -3.33);
  add(pipe);
  for (const y of [0.4, 1.6, 2.8]) {
    const clamp = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 14), rust);
    clamp.position.set(2.15, y, -3.3);
    add(clamp);
  }

  // Gutter grate at the foot of the curb.
  const iron = kit.surface({ color: 0x15181d, roughness: 0.5, metalness: 0.7, wet: { wetRoughness: 0.25, darken: 0.8, envBoost: 1.6 } });
  const grate = new THREE.Group();
  grate.add(box(0.7, 0.012, 0.28, iron, 0, 0.006, 0));
  for (let i = 0; i < 9; i++) grate.add(box(0.03, 0.02, 0.28, iron, -0.32 + i * 0.08, 0.016, 0));
  grate.position.set(-1.35, 0.003, -2.12);
  add(grate, false, true);

  // Vending machine on the sidewalk: body, lit panel, buttons, dispenser slot, top strip.
  const vm = new THREE.Group();
  vm.position.set(0.9, 0.14, -3.0);
  const bodyMat = kit.surface({ color: 0x8e2a24, roughness: 0.35, metalness: 0.25, wet: { dryRoughness: 0.35, wetRoughness: 0.2, darken: 0.85, envBoost: 2 } });
  vm.add(box(0.8, 1.8, 0.7, bodyMat, 0, 0.9, 0));
  const panelTex = vendingPanelTexture();
  const panelMat = kit.track(
    new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.2, emissive: 0xffffff, emissiveMap: panelTex, emissiveIntensity: 2.4, map: panelTex }),
  );
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 1.16), panelMat);
  panel.position.set(-0.06, 1.18, 0.352);
  vm.add(panel);
  const frame = kit.surface({ color: 0x1b1e24, roughness: 0.4, metalness: 0.5 });
  for (const [w, h, x, y] of [[0.64, 0.035, -0.06, 1.775], [0.64, 0.035, -0.06, 0.585], [0.035, 1.2, -0.375, 1.18], [0.035, 1.2, 0.255, 1.18]] as const) {
    vm.add(box(w, h, 0.03, frame, x, y, 0.355));
  }
  const stripMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x113a3a, emissive: 0x2ee6d6, emissiveIntensity: 3.2 }));
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.02), stripMat);
  strip.position.set(0, 1.74, 0.36);
  vm.add(strip);
  const btnMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x1a2a2a, emissive: 0xff9e3d, emissiveIntensity: 1.6 }));
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.02), btnMat);
    b.position.set(0.315, 1.5 - i * 0.055, 0.36);
    vm.add(b);
  }
  vm.add(box(0.5, 0.2, 0.06, kit.surface({ color: 0x050607, roughness: 0.9 }), 0, 0.38, 0.33)); // dispenser
  const coin = box(0.05, 0.1, 0.02, frame, 0.3, 1.0, 0.36);
  vm.add(coin);
  add(vm);
  const vmLight = new THREE.PointLight(0xaef6ff, 6, 6.5, 1.6);
  vmLight.position.set(0.85, 1.0, -2.3);
  root.add(vmLight);
  practicals.push({ light: vmLight, lightBase: 6, minOn: 0.04 }, { material: panelMat, emissiveBase: 2.4, minOn: 0.45 }, { material: stripMat, emissiveBase: 3.2, minOn: 0.2 }, { material: btnMat, emissiveBase: 1.6, minOn: 0.4 });

  // Japanese signage (src/world/signage): neon, lit box signs, enamel plate, wooden plate, poster, vending stickers.
  const signBuilds: SignBuild[] = [];
  for (const placed of TEST_STREET_SIGNS) {
    const built = buildSign(placed.spec, kit);
    built.group.position.set(...placed.pos);
    root.add(built.group);
    signBuilds.push(built);
    if (built.practical) {
      practicals.push(built.practical);
      if (placed.spill) {
        const l = new THREE.PointLight(new THREE.Color(placed.spec.color), placed.spill.intensity, placed.spill.distance, 1.7);
        l.position.set(placed.pos[0] + placed.spill.offset[0], placed.pos[1] + placed.spill.offset[1], placed.pos[2] + placed.spill.offset[2]);
        root.add(l);
        practicals.push({ light: l, lightBase: placed.spill.intensity, minOn: 0.04 });
      }
    }
  }

  // Sodium wall lamp on a bracket; a spot light that casts the one extra shadow.
  const lampMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: 0xff9e3d, emissiveIntensity: 5 }));
  const lamp = new THREE.Group();
  lamp.position.set(-2.0, 2.8, -3.2);
  lamp.add(box(0.05, 0.05, 0.4, iron, 0, 0.1, 0.1));
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.14, 16, 1, true), kit.surface({ color: 0x20252c, roughness: 0.5, metalness: 0.6 }));
  shade.position.set(0, 0.04, 0.38);
  (shade.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  lamp.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), lampMat);
  bulb.position.set(0, -0.02, 0.38);
  lamp.add(bulb);
  add(lamp, true, false);
  const spot = new THREE.SpotLight(0xffa24a, 38, 11, 0.6, 0.8, 1.5);
  spot.position.set(-2.0, 2.75, -2.8);
  spot.target.position.set(-1.2, 0, -0.9);
  spot.castShadow = shadowsOn;
  spot.shadow.mapSize.set(Math.max(512, ctx.quality.shadowMapSize / 2), Math.max(512, ctx.quality.shadowMapSize / 2));
  spot.shadow.bias = -0.0008;
  spot.shadow.normalBias = 0.01;
  root.add(spot, spot.target);
  practicals.push({ light: spot, lightBase: 38, material: lampMat, emissiveBase: 5, minOn: 0 });

  // Wall lamps either side of the signs: motivated light that lifts the brick and the sidewalk at night (readability floor).
  for (const sp of [
    { pos: [-5.1, 2.3, -3.39] as [number, number, number], yaw: 0, intensity: 5, distance: 8 },
    { pos: [4.3, 2.1, -3.39] as [number, number, number], yaw: 0, color: 0xff9a5a, intensity: 5, distance: 8 },
  ]) {
    const l = wallSconce(kit, sp);
    root.add(l.group);
    practicals.push(...l.practicals);
    extraDispose.push(() => l.geos.forEach((g) => g.dispose()));
  }

  // Cardboard boxes stacked on the sidewalk.
  const card = kit.surface({ texture: 'tex_cardboard', roughness: 0.95, wet: { wetRoughness: 0.7, darken: 0.65, envBoost: 1.1 } });
  add(box(0.5, 0.4, 0.4, card, 2.9, 0.34, -3.0, 0.4));
  add(box(0.4, 0.3, 0.35, card, 2.85, 0.69, -3.02, 0.4));
  const bx = box(0.35, 0.28, 0.3, card, 3.55, 0.28, -2.9, 0.4);
  bx.rotation.y = 0.3;
  add(bx);

  // Puddle with the vending machine and neon mirrored in it.
  const puddle = createPuddle(ctx.quality, { rx: 1.4, rz: 1.0, seed: 1.7, yaw: 0.2 });
  puddle.position.set(0.3, puddle.position.y, 0.55);
  puddle.receiveShadow = false;
  root.add(puddle);
  const puddle2 = createPuddle({ ...ctx.quality, planarPuddles: false }, { rx: 0.35, rz: 0.22, seed: 4.1 });
  puddle2.position.set(1.7, puddle2.position.y, 0.5);
  root.add(puddle2);

  // Cans, caps, butts: the small-detail rule (within 2 m of the camera start there is always clutter).
  const canGeo = new THREE.CylinderGeometry(0.033, 0.033, 0.122, 18);
  const rimGeo = new THREE.CylinderGeometry(0.029, 0.033, 0.006, 18);
  const canDefs: Array<[string, string, string, [number, number, number], number, boolean]> = [
    ['#b8281f', '#e8e0d0', '#ff9e3d', [0.38, 0.061, 1.05], 0, false],
    ['#1f7f86', '#e8e0d0', '#2ee6d6', [-0.04, 0.033, 0.95], 1.2, true],
    ['#d98a2e', '#2a2f3a', '#e8e0d0', [-0.62, 0.061, 0.55], 0, false],
    ['#b8281f', '#e8e0d0', '#ff9e3d', [1.05, 0.033, 0.35], 2.4, true],
    ['#1f7f86', '#e8e0d0', '#2ee6d6', [0.75, 0.061, -0.3], 0, false],
  ];
  for (const [body, band, accent, p, yaw, lying] of canDefs) {
    const tex = canTexture(body, band, accent);
    extraDispose.push(() => tex.dispose());
    const mat = kit.track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.32, metalness: 0.65 }));
    const can = new THREE.Group();
    can.add(new THREE.Mesh(canGeo, mat));
    const rim = new THREE.Mesh(rimGeo, kit.surface({ color: 0xb9bec6, roughness: 0.3, metalness: 0.9 }));
    rim.position.y = 0.064;
    can.add(rim);
    can.position.set(...p);
    if (lying) {
      can.rotation.z = Math.PI / 2;
      can.rotation.y = yaw;
    } else can.rotation.y = yaw;
    add(can);
  }
  const capGeo = new THREE.CylinderGeometry(0.013, 0.014, 0.005, 12);
  const capColors = [0xe2382b, 0xd9b98a, 0x2ee6d6, 0xc0c4cc];
  for (let i = 0; i < 7; i++) {
    const cap = new THREE.Mesh(capGeo, kit.surface({ color: capColors[i % capColors.length] ?? 0xcccccc, roughness: 0.4, metalness: 0.7 }));
    cap.position.set(-0.8 + rng() * 2.2, 0.0035 + (i % 3) * 0.0001, 0.2 + rng() * 1.1);
    cap.rotation.set((rng() - 0.5) * 0.3, rng() * 6, (rng() - 0.5) * 0.3);
    add(cap, true, true);
  }
  const buttMat = kit.surface({ color: 0xe8e0d0, roughness: 0.9 });
  const tipMat = kit.surface({ color: 0xa8641e, roughness: 0.9 });
  for (let i = 0; i < 6; i++) {
    const butt = new THREE.Group();
    butt.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.045, 8), buttMat));
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.014, 8), tipMat);
    tip.position.y = 0.015;
    butt.add(tip);
    butt.rotation.z = Math.PI / 2;
    butt.rotation.y = rng() * 6;
    butt.position.set(-1.2 + rng() * 2.6, 0.005, 0.1 + rng() * 1.3);
    add(butt, true, true);
  }
  // Receipts, wrappers and a coin.
  const paper = kit.surface({ color: 0xe8e0d0, roughness: 0.95 });
  for (let i = 0; i < 4; i++) {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(0.035 + rng() * 0.02, 0.08 + rng() * 0.05), paper);
    r.rotation.set(-Math.PI / 2 + (rng() - 0.5) * 0.12, 0, rng() * 6);
    r.position.set(-0.9 + rng() * 2.4, 0.003 + i * 0.0005, 0.3 + rng() * 1.2);
    add(r, false, true);
  }
  const coinMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.002, 16), kit.surface({ color: 0xd8b04a, roughness: 0.5, metalness: 0.8 }));
  coinMesh.position.set(0.22, 0.0035, 0.75);
  add(coinMesh, false, true);
  // A snapped chopstick pair.
  const wood = kit.surface({ texture: 'tex_wood_old', roughness: 0.8 });
  for (let i = 0; i < 2; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.006, 0.006), wood);
    s.position.set(0.55 + i * 0.03, 0.004, 0.55 + i * 0.02);
    s.rotation.y = 0.4 + i * 0.1;
    add(s, true, true);
  }

  // Gravel and grit scattered as one instanced mesh (one draw call).
  const pebbleCount = 220;
  const pebbles = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.012, 0), kit.surface({ color: 0x5b6068, roughness: 0.9 }), pebbleCount);
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < pebbleCount; i++) {
    const s = 0.4 + rng() * 1.2;
    e.set(rng() * 3, rng() * 3, rng() * 3);
    q.setFromEuler(e);
    mtx.compose(new THREE.Vector3((rng() - 0.5) * 6, 0.004, -2 + rng() * 4.5), q, new THREE.Vector3(s, s * 0.6, s));
    pebbles.setMatrixAt(i, mtx);
  }
  pebbles.castShadow = true;
  pebbles.receiveShadow = true;
  root.add(pebbles);

  const baseLamp = 38;
  const update = (t: number, _dt: number, look: { lighting: { practicals: number } }): void => {
    // The lamp stutters now and then, like a tired ballast.
    const k = practicalLevel({ minOn: 0 }, look.lighting.practicals);
    const n = Math.sin(t * 31.7) * Math.sin(t * 7.3);
    const dip = n > 0.93 ? 0.45 : 1;
    spot.intensity = baseLamp * k * dip;
    lampMat.emissiveIntensity = 5 * k * (dip < 1 ? 0.6 : 1);
  };

  return {
    id: 'test_street',
    root,
    colliders: streetColliders(),
    // The spawn sits behind every named camera pose (they all look toward -z from z <= 3.6), so stills never show the rat.
    anchors: {
      start: { pos: new THREE.Vector3(0, 0, 5.5), yaw: Math.PI },
      door_room: { pos: new THREE.Vector3(-4.5, 0, 5.5), yaw: Math.PI },
      machine: new THREE.Vector3(0.9, 0.14, -2.6),
      puddle: new THREE.Vector3(0.3, 0, 0.55),
    },
    links: [{ to: 'test_room', via: 'door_room' }],
    cameraPoses: {
      default: { pos: [0.6, 0.11, 1.35], target: [-0.05, 0.5, -2.2] },
      vending: { pos: [0.2, 0.2, -0.5], target: [0.9, 1.0, -3.0] },
      puddle: { pos: [0.9, 0.05, 1.3], target: [0.2, 0.25, -1.2] },
      lamp: { pos: [0.4, 0.15, 0.2], target: [-2.0, 2.0, -3.0] },
      signs: { pos: [0.4, 0.6, 3.6], target: [-0.2, 2.1, -3.4] },
      signs_left: { pos: [-2.2, 0.5, 3.0], target: [-3.0, 2.0, -3.4] },
      signs_right: { pos: [2.6, 0.5, 3.0], target: [3.3, 2.1, -3.4] },
      signs_close: { pos: [-0.4, 0.4, 0.4], target: [-0.7, 1.9, -3.4] },
    },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, -0.5), halfSize: 5, follow: true },
    groundY: 0,
    update,
    dispose: () => {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry) m.geometry.dispose();
      });
      kit.dispose();
      signBuilds.forEach((b) => b.dispose());
      panelTex.dispose();
      extraDispose.forEach((f) => f());
    },
  };
}

export const testStreet: RegionModule = {
  id: 'test_street',
  build: (ctx) => build(ctx),
};
