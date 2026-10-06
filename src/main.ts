import * as THREE from 'three';
import { createRng } from './core/rng';
import { frameStats, installDebugApi } from './debug/api';

/** P0 scaffold: a small lit test scene (a rat-scale alley with a few props). Real boot flow comes later. */
function boot(): void {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080b);
  scene.fog = new THREE.Fog(0x07080b, 2, 12);

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.02, 60);
  camera.position.set(0.6, 0.35, 1.2);
  camera.lookAt(0, 0.1, 0);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.85 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const rng = createRng(1);
  const palette = [0x8a3b2e, 0x3e5a6b, 0x6b5a3e, 0x4a4a52];
  for (let i = 0; i < 12; i++) {
    const s = 0.1 + rng() * 0.25;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(s, s, s),
      new THREE.MeshStandardMaterial({ color: palette[i % palette.length] ?? 0x4a4a52, roughness: 0.7 }),
    );
    box.position.set((rng() - 0.5) * 3, s / 2, (rng() - 0.5) * 3 - 0.5);
    box.rotation.y = rng() * Math.PI;
    box.castShadow = true;
    box.receiveShadow = true;
    scene.add(box);
  }

  scene.add(new THREE.HemisphereLight(0x4a5a88, 0x25202a, 1.6));
  const lamp = new THREE.PointLight(0xffb36b, 6, 8, 1.6);
  lamp.position.set(-0.6, 1.2, 0.3);
  lamp.castShadow = true;
  scene.add(lamp);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let timeScale = 1;
  let t = 0;
  let last = performance.now();
  if (new URLSearchParams(location.search).has('debug')) {
    const api = installDebugApi({ renderer, camera, setTimeScale: (n) => (timeScale = n) }, __BUILD_ID__);
    api.ready = true;
  }

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    frameStats.lastFrameMs = dt;
    frameStats.fps += (1000 / Math.max(1, dt) - frameStats.fps) * 0.1;
    t += (dt / 1000) * timeScale;
    lamp.intensity = 6 + Math.sin(t * 9) * 0.2;
    camera.position.x = 0.6 + Math.sin(t * 0.2) * 0.3;
    camera.lookAt(0, 0.1, 0);
    renderer.render(scene, camera);
  });
}

boot();
