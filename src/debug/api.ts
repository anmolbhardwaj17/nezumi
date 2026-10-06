import * as THREE from 'three';

/** Debug API contract from harness/design/VERIFY.md. Exposed only when the URL has ?debug=1. */
export interface DebugHost {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  setTimeScale(n: number): void;
}

export interface NezumiDebugState {
  scene: string;
  mission?: string;
  region?: string;
  objective?: string;
  player?: { pos: [number, number, number]; hidden: boolean; detected: boolean };
  fps: number;
}

export interface NezumiApi {
  ready: boolean;
  version: string;
  debug: {
    state(): NezumiDebugState;
    setCamera(pose: string | { pos: [number, number, number]; target: [number, number, number] }): void;
    timeScale(n: number): void;
    perf(ms: number): Promise<{ avgFps: number; p95FrameMs: number; drawCalls: number; triangles: number; textures: number }>;
    events(): Array<{ t: number; type: string; data?: unknown }>;
    hud(visible: boolean): void;
    screenshotPoses(): string[];
    startMission(id: string): Promise<void>;
    loadRegion(id: string): Promise<void>;
    autopilot(id: string): Promise<{ ok: boolean; ms: number; reason?: string; detections: number }>;
  };
}

declare global {
  interface Window {
    __nezumi?: NezumiApi;
  }
}

export const frameStats = { fps: 60, lastFrameMs: 16.6 };

export function installDebugApi(host: DebugHost, version: string): NezumiApi {
  const samples: number[] = [];
  const notYet = (what: string) => Promise.reject(new Error(`${what} is not implemented yet`));
  const api: NezumiApi = {
    ready: false,
    version,
    debug: {
      state: () => ({ scene: 'test', fps: Math.round(frameStats.fps) }),
      setCamera: (pose) => {
        if (typeof pose === 'string') return;
        host.camera.position.set(...pose.pos);
        host.camera.lookAt(new THREE.Vector3(...pose.target));
      },
      timeScale: (n) => host.setTimeScale(Math.min(4, Math.max(0.25, n))),
      perf: (ms) =>
        new Promise((resolve) => {
          samples.length = 0;
          const start = performance.now();
          const tick = (): void => {
            samples.push(frameStats.lastFrameMs);
            if (performance.now() - start < ms) return void requestAnimationFrame(tick);
            const sorted = [...samples].sort((a, b) => a - b);
            const avg = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
            const info = host.renderer.info;
            resolve({
              avgFps: 1000 / Math.max(0.001, avg),
              p95FrameMs: sorted[Math.floor(sorted.length * 0.95)] ?? avg,
              drawCalls: info.render.calls,
              triangles: info.render.triangles,
              textures: info.memory.textures,
            });
          };
          requestAnimationFrame(tick);
        }),
      events: () => [],
      hud: () => undefined,
      screenshotPoses: () => [],
      startMission: (id) => notYet(`startMission(${id})`),
      loadRegion: (id) => notYet(`loadRegion(${id})`),
      autopilot: (id) => notYet(`autopilot(${id})`),
    },
  };
  window.__nezumi = api;
  return api;
}
