import * as THREE from 'three';
import { getTexture } from '../assets/registry';
import type { TextureId } from '../assets/ids.generated';
import { createRng } from '../core/rng';
import { tileMeters } from '../data/materials';
import { tiledBox, tiledPlane } from './prefabs/geom';

/** P0 scaffold: a small lit test scene (a rat-scale alley with a few props). Replaced by real regions later. */
export interface TestScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Fixed-step update. */
  update(simTime: number): void;
  /** Called per render frame with the sim time already interpolated. */
  pose(simTime: number): void;
  resize(w: number, h: number): void;
  /** When true, pose() leaves the camera alone (debug.setCamera). */
  manualCamera: boolean;
}

export function buildTestScene(aspect: number): TestScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080b);
  scene.fog = new THREE.Fog(0x07080b, 2, 12);

  const camera = new THREE.PerspectiveCamera(60, aspect, 0.02, 60);
  camera.position.set(0.2, 0.38, 1.05);
  camera.lookAt(0, 0.08, 0);

  // Texture repeat is texture-level and the registry texture is shared with every region, so the scale lives in the
  // geometry UVs (tiledPlane, tiledBox) and the material never touches `repeat`.
  const textured = (id: TextureId, roughness = 0.85): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ map: getTexture(id), roughness });

  const floor = new THREE.Mesh(tiledPlane(20, 20, tileMeters('tex_concrete_wet')), textured('tex_concrete_wet', 0.8));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Four placeholder-material samples in a row (registry placeholders: tiles, planks, bricks, stripes).
  const samples: TextureId[] = ['tex_tile_kitchen_grimy', 'tex_wood_old', 'tex_sewer_brick_wet', 'tex_corrugated_metal'];
  samples.forEach((id, i) => {
    const slab = new THREE.Mesh(tiledBox(0.22, 0.22, 0.22, tileMeters(id)), textured(id));
    slab.position.set(-0.42 + i * 0.28, 0.11, 0.1);
    slab.rotation.y = -0.25;
    slab.castShadow = true;
    slab.receiveShadow = true;
    scene.add(slab);
  });

  const rng = createRng(1);
  const palette = [0x8a3b2e, 0x3e5a6b, 0x6b5a3e, 0x4a4a52];
  for (let i = 0; i < 12; i++) {
    const s = 0.1 + rng() * 0.25;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(s, s, s),
      new THREE.MeshStandardMaterial({ color: palette[i % palette.length] ?? 0x4a4a52, roughness: 0.7 }),
    );
    box.position.set((rng() - 0.5) * 3, s / 2, (rng() - 0.5) * 2.5 - 1.6);
    box.rotation.y = rng() * Math.PI;
    box.castShadow = true;
    box.receiveShadow = true;
    scene.add(box);
  }

  scene.add(new THREE.HemisphereLight(0x8090b8, 0x3a3640, 3.4));
  const lamp = new THREE.PointLight(0xffc48a, 5, 8, 1.4);
  lamp.position.set(-0.4, 0.9, 0.9);
  lamp.castShadow = true;
  scene.add(lamp);

  const pose = (t: number): void => {
    if (api.manualCamera) return;
    camera.position.x = 0.2 + Math.sin(t * 0.2) * 0.15;
    camera.lookAt(0, 0.08, 0);
  };
  const api: TestScene = {
    manualCamera: false,
    scene,
    camera,
    update: (t) => {
      lamp.intensity = 5 + Math.sin(t * 9) * 0.2;
    },
    pose,
    resize: (w, h) => {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
  };
  return api;
}
