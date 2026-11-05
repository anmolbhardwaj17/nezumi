import * as THREE from 'three';
import { COSMETIC_MAKERS, RatAnimator, RatModel, type CosmeticId, type SocketName } from '../../actors/rat';

/**
 * The turning Haru on the results unlock card (P6-004): his own model wearing the new cosmetic, in a small canvas with its
 * own WebGL context, so the pinned scene behind the card is not touched. One lives only while its card shows: `dispose`
 * frees the model, the renderer and the context (`haruPreviewStats` is the leak check). Head items are framed on the head
 * and sway, so the body never swings in front of them; body items get a full turn. A still one (reduced motion) draws once.
 */
export interface HaruPreview {
  readonly canvas: HTMLCanvasElement;
  step(dtMs: number): void;
  dispose(): void;
  describe(): Record<string, unknown>;
}

const stats = { built: 0, disposed: 0, failed: 0 };
export const haruPreviewStats = (): { built: number; disposed: number; failed: number; live: number } => ({ ...stats, live: stats.built - stats.disposed });

const SWAY_RAD = 0.6;
const SWAY_RATE = 0.9;
const SPIN_RATE = 0.8;
/** The face turned this far off the camera, the look of a portrait. */
const THREE_QUARTER = 0.35;

export function createHaruPreview(wear: ReadonlyArray<readonly [SocketName, CosmeticId]>, o: { width: number; height: number; still: boolean }): HaruPreview | null {
  let renderer: THREE.WebGLRenderer;
  const canvas = document.createElement('canvas');
  canvas.className = 'results-haru';
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  } catch {
    stats.failed += 1;
    return null; // the card keeps the item's icon
  }
  stats.built += 1;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(o.width, o.height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setClearColor(0x000000, 0);

  const model = new RatModel();
  for (const [slot, id] of wear) model.setCosmetic(slot, COSMETIC_MAKERS[id]());
  const anim = new RatAnimator(model);
  anim.update(1 / 60, { speed: 0 });
  model.object.updateMatrixWorld(true);

  const whole = wear.some(([slot]) => slot === 'body');
  const head = (model.bones['skull'] ?? model.object).getWorldPosition(new THREE.Vector3());
  const middle = new THREE.Box3().setFromObject(model.object, true).getCenter(new THREE.Vector3());
  const focus = whole ? middle : head.clone().lerp(middle, wear.some(([slot]) => slot === 'neck') ? 0.22 : 0.06);
  // The way the rat faces, read from the model.
  const facing = Math.atan2(head.x - middle.x, head.z - middle.z);

  const scene = new THREE.Scene();
  const turn = new THREE.Group();
  model.object.position.sub(focus);
  turn.add(model.object);
  scene.add(turn);
  scene.add(new THREE.HemisphereLight(0x9fb4c8, 0x2a2118, 1.5));
  const key = new THREE.DirectionalLight(0xffd9a8, 3.2);
  key.position.set(0.5, 0.8, 0.9);
  const rim = new THREE.DirectionalLight(0x2ee6d6, 1.6);
  rim.position.set(-0.8, 0.5, -0.7);
  scene.add(key, rim);

  const camera = new THREE.PerspectiveCamera(30, o.width / o.height, 0.01, 4);
  const dist = whole ? 0.52 : 0.26;
  camera.position.set(0, dist * 0.2, dist);
  camera.lookAt(0, 0, 0);

  let t = 0;
  let frames = 0;
  let gone = false;
  const pose = (): void => {
    const yaw = whole ? t * SPIN_RATE : THREE_QUARTER + (o.still ? 0 : Math.sin(t * SWAY_RATE) * SWAY_RAD);
    turn.rotation.y = -facing + yaw;
    renderer.render(scene, camera);
    frames += 1;
  };
  pose();

  return {
    canvas,
    step(dtMs) {
      if (gone || o.still) return;
      const dt = Math.min(0.1, dtMs / 1000);
      t += dt;
      anim.update(dt, { speed: 0 });
      pose();
    },
    dispose() {
      if (gone) return;
      gone = true;
      stats.disposed += 1;
      model.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
    describe() {
      return { wear: wear.map(([slot, id]) => `${slot}:${id}`), frames, still: o.still, yaw: turn.rotation.y, calls: renderer.info.render.calls };
    },
  };
}
