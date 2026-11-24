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
  /** Sets the drawing size (css px) and draws. */
  size(width: number, height: number): void;
  step(dtMs: number): void;
  dispose(): void;
  describe(): Record<string, unknown>;
}

const stats = { built: 0, disposed: 0, failed: 0 };
export const haruPreviewStats = (): {
  built: number;
  disposed: number;
  failed: number;
  live: number;
} => ({ ...stats, live: stats.built - stats.disposed });

const SWAY_RAD = 0.6;
const SWAY_RATE = 0.9;
const SPIN_RATE = 0.8;
/** The face turned this far off the camera, the look of a portrait. */
const THREE_QUARTER = 0.35;

/**
 * P7-407: the preview is built in steps, one per call of `advance()` (one per results tick), so no single frame pays for the
 * whole of it: the context and the bare rat, each cosmetic's make (a first make builds its geometry: the haori is about
 * 60 ms) and its skinning, the framing, then the programs compiled without blocking (`compileAsync`, the context's parallel
 * compile) and the first draw. Before this the card's first tick did it all at once (the M30 end beat froze 350 to 900 ms).
 * `advance()` returns the preview once it is ready to draw (`size` draws it), `null` while it builds and after a failure (`failed`).
 */
export interface HaruPreviewBuild {
  advance(): HaruPreview | null;
  /** The context could not be made: the card keeps the item's icon. */
  readonly failed: boolean;
  /** Steps taken so far (debug). */
  readonly steps: number;
  /** Wall ms of each step so far (debug: the slowest one is the frame the card's show pays). */
  readonly stepMs: readonly number[];
  /** Frees whatever was built (a card left before its preview was ready). */
  cancel(): void;
}

export function startHaruPreview(wear: ReadonlyArray<readonly [SocketName, CosmeticId]>, o: { still: boolean }): HaruPreviewBuild {
  const canvas = document.createElement('canvas');
  canvas.className = 'results-haru';
  let renderer: THREE.WebGLRenderer | null = null;
  let model: RatModel | null = null;
  let anim: RatAnimator | null = null;
  const scene = new THREE.Scene();
  const turn = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 4);
  const whole = wear.some(([slot]) => slot === 'body');
  let facing = 0;
  let made: Array<ReturnType<(typeof COSMETIC_MAKERS)[CosmeticId]>> = [];
  let step = 0;
  let compiled: 'no' | 'waiting' | 'yes' = 'no';
  let failed = false;
  let done: HaruPreview | null = null;
  let gone = false;
  const stepMs: number[] = [];

  const free = (): void => {
    if (gone) return;
    gone = true;
    stats.disposed += 1;
    model?.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
    canvas.remove();
  };

  const finish = (r: THREE.WebGLRenderer, a: RatAnimator): HaruPreview => {
    let t = 0;
    let frames = 0;
    const pose = (): void => {
      const yaw = whole ? t * SPIN_RATE : THREE_QUARTER + (o.still ? 0 : Math.sin(t * SWAY_RATE) * SWAY_RAD);
      turn.rotation.y = -facing + yaw;
      r.render(scene, camera);
      frames += 1;
    };
    // The first pose's turn, set now (drawn on `size`), so the yaw reads the same before and after the first draw.
    turn.rotation.y = -facing + (whole ? 0 : THREE_QUARTER);
    return {
      canvas,
      size(width, height) {
        r.setSize(Math.max(1, width), Math.max(1, height), false);
        camera.aspect = Math.max(1, width) / Math.max(1, height);
        camera.updateProjectionMatrix();
        pose();
      },
      step(dtMs) {
        if (gone || o.still) return;
        const dt = Math.min(0.1, dtMs / 1000);
        t += dt;
        a.update(dt, { speed: 0 });
        pose();
      },
      dispose: free,
      describe() {
        return {
          wear: wear.map(([slot, id]) => `${slot}:${id}`),
          frames,
          still: o.still,
          yaw: turn.rotation.y,
          calls: r.info.render.calls,
        };
      },
    };
  };

  return {
    get failed() {
      return failed;
    },
    get steps() {
      return step;
    },
    get stepMs() {
      return stepMs;
    },
    cancel() {
      if (renderer) free();
      gone = true;
    },
    advance() {
      if (done || failed || gone) return done;
      const t0 = performance.now();
      const out = advanceStep();
      stepMs.push(Math.round(performance.now() - t0));
      return out;
    },
  };

  function advanceStep(): HaruPreview | null {
    const k = step++;
    if (k === 0) {
      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: 'low-power',
        });
      } catch {
        stats.failed += 1;
        failed = true;
        return null;
      }
      stats.built += 1;
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.setClearColor(0x000000, 0);
      model = new RatModel();
      return null;
    }
    const r = renderer;
    const m = model;
    if (!r || !m) return null;
    // Each cosmetic: made (its geometry built on a first make), then put on (skinned to the rat) on the next step.
    const w = k - 1;
    if (w < wear.length * 2) {
      const i = Math.floor(w / 2);
      const pair = wear[i];
      if (!pair) return null;
      if (w % 2 === 0) made[i] = COSMETIC_MAKERS[pair[1]]();
      else {
        const c = made[i];
        if (c) m.setCosmetic(pair[0], c);
      }
      return null;
    }
    if (!anim) {
      made = [];
      anim = new RatAnimator(m);
      anim.update(1 / 60, { speed: 0 });
      m.object.updateMatrixWorld(true);
      const head = (m.bones['skull'] ?? m.object).getWorldPosition(new THREE.Vector3());
      const middle = new THREE.Box3().setFromObject(m.object, true).getCenter(new THREE.Vector3());
      const focus = whole ? middle : head.clone().lerp(middle, wear.some(([slot]) => slot === 'neck') ? 0.22 : 0.06);
      // The way the rat faces, read from the model.
      facing = Math.atan2(head.x - middle.x, head.z - middle.z);
      m.object.position.sub(focus);
      turn.add(m.object);
      scene.add(turn);
      scene.add(new THREE.HemisphereLight(0x9fb4c8, 0x2a2118, 1.5));
      const key = new THREE.DirectionalLight(0xffd9a8, 3.2);
      key.position.set(0.5, 0.8, 0.9);
      const rim = new THREE.DirectionalLight(0x2ee6d6, 1.6);
      rim.position.set(-0.8, 0.5, -0.7);
      scene.add(key, rim);
      const dist = whole ? 0.52 : 0.26;
      camera.position.set(0, dist * 0.2, dist);
      camera.lookAt(0, 0, 0);
      return null;
    }
    if (compiled === 'no') {
      compiled = 'waiting';
      r.compileAsync(scene, camera).then(
        () => void (compiled = 'yes'),
        () => void (compiled = 'yes'),
      );
      return null;
    }
    if (compiled === 'waiting') return null;
    done = finish(r, anim);
    return done;
  }
}
