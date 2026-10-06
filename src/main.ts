import * as THREE from 'three';
import { assets } from './assets/registry';
import { Game } from './core/game';
import { attachPointerLock, GamepadDevice, InputManager, KeyboardMouseDevice } from './core/input';
import { frameStats, installDebugApi } from './debug/api';
import { createInputOverlay, type InputOverlay } from './debug/inputOverlay';
import { loadUiFonts } from './ui/fonts';
import { createTitleScreen, type TitleScreen } from './ui/title';
import { readQualityLevel } from './render/quality';
import { initRapier } from './physics/rapier';
import { RenderSystem } from './render/renderSystem';
import { createFade } from './ui/fade';
import { RegionRuntime } from './world/regionRuntime';
import { buildTestScene, type TestScene } from './world/testScene';

async function boot(): Promise<void> {
  const gameRoot = document.getElementById('game-root') as HTMLElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;
  const game = new Game();
  const input = new InputManager();
  input.addDevice(new KeyboardMouseDevice());
  input.addDevice(new GamepadDevice());
  game.addLateSystem(() => input.endStep());
  attachPointerLock(gameRoot, () => game.scene === 'test');

  let storage: Storage | undefined;
  try {
    storage = window.localStorage;
  } catch {
    storage = undefined;
  }
  const render = new RenderSystem(gameRoot, readQualityLevel(location.search, storage));
  const renderer = render.renderer;
  render.setSize(window.innerWidth, window.innerHeight);

  await initRapier(); // WASM must be ready before any physics world exists
  await assets.init(import.meta.env.BASE_URL);
  let world: TestScene = buildTestScene(window.innerWidth / window.innerHeight);
  render.setScene(world.scene, world.camera, null);
  const regions = new RegionRuntime(
    render,
    () => window.innerWidth / window.innerHeight,
    (w) => {
      world = w;
    },
    game,
    input,
    createFade(uiRoot),
  );
  window.addEventListener('resize', () => {
    render.setSize(window.innerWidth, window.innerHeight);
    world.resize(window.innerWidth, window.innerHeight);
  });

  game.addSystem(() => world.update(game.loop.simTime));
  input.onPress('pause', () => {
    if (game.scene === 'test') game.setPaused(!game.loop.paused);
  });
  let overlay: InputOverlay | null = null;

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dtMs = now - last;
    last = now;
    frameStats.lastFrameMs = dtMs;
    frameStats.fps += (1000 / Math.max(1, dtMs) - frameStats.fps) * 0.1;
    input.poll(dtMs / 1000);
    overlay?.update();
    const { alpha } = game.loop.advance(dtMs / 1000);
    world.pose(game.loop.simTime + alpha * game.loop.stepSec);
    render.render(dtMs / 1000, game.loop.simTime + alpha * game.loop.stepSec);
  });

  await loadUiFonts();

  let title: TitleScreen | null = null;
  const startGame = (): void => {
    if (game.scene !== 'title') return;
    game.setScene('test');
    void title?.hide();
    title = null;
  };
  title = createTitleScreen(uiRoot, { version: __BUILD_ID__, input, onStart: startGame });
  game.setScene('title');

  if (new URLSearchParams(location.search).has('debug')) {
    overlay = createInputOverlay(input);
    const api = installDebugApi(
      {
        renderer,
        getRegion: () => regions.regionId,
        loadRegion: async (id, variant) => {
          startGame();
          await regions.load(id, variant);
          world.resize(window.innerWidth, window.innerHeight);
        },
        setTime: (t) => regions.setTime(t),
        setWeather: (w) => regions.setWeather(w),
        setNamedCamera: (name) => regions.setPose(name),
        cameraPoses: () => regions.poses(),
        getScene: () => game.scene,
        setTimeScale: (n) => game.setTimeScale(n),
        setCamera: (pose) => {
          world.manualCamera = true;
          world.camera.position.set(...pose.pos);
          world.camera.lookAt(new THREE.Vector3(...pose.target));
        },
        setColliderDebug: (on) => regions.setColliderDebug(on),
        colliderDebug: () => regions.colliderDebug,
        colliderCount: () => regions.colliderCount(),
        playerSnapshot: () => regions.playerSnapshot(),
        respawn: (anchor) => regions.respawn(anchor),
        regionCommand: (cmd, args) => regions.regionCommand(cmd, args),
        setHudVisible: (v) => hudRoot.classList.toggle('hud-hidden', !v),
        onAnyEvent: (fn) => game.bus.onAny(fn),
        injectInput: (action, value) => input.inject(action, value as Parameters<InputManager['inject']>[1]),
        activeActions: () => input.snapshot().active,
        now: () => game.loop.simTime,
      },
      __BUILD_ID__,
    );
    api.ready = true;
  }
}

void boot();
