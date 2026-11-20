import type * as THREE from 'three';
import { movePresetName } from '../actors/player/moveTuning';
import { textureMemory } from './textureMemory';
import type { FrameStats } from './frameTiming';
import { probeResult, setSlowFrame, slowFrameMs, startRecording, stillDraining, stopRecording } from './frameProbe';

/**
 * Debug API contract from harness/design/VERIFY.md. Exposed only when the URL has ?debug=1.
 * Systems that do not exist yet return a rejected Promise with a clear "not implemented" error
 * (verify.mjs catches it; nothing is logged to the console).
 */
export interface DebugHost {
  renderer: THREE.WebGLRenderer;
  getScene(): string;
  getRegion(): string | undefined;
  loadRegion(id: string, variant?: Record<string, string>): Promise<void>;
  setTime(time: string): void;
  setWeather(weather: string): void;
  /** Applies a named region camera pose; false if unknown. */
  setNamedCamera(name: string): boolean;
  cameraPoses(): string[];
  setTimeScale(n: number): void;
  setCamera(pose: { pos: [number, number, number]; target: [number, number, number] }): void;
  setHudVisible(v: boolean): void;
  /** Show or hide the Rapier collider lines; returns the new state. */
  setColliderDebug(on: boolean): boolean;
  colliderDebug(): boolean;
  colliderCount(): number;
  playerSnapshot(): PlayerFacts | undefined;
  /** Puts the player on a named anchor (default 'start'); false if there is no player or anchor. */
  respawn(anchor?: string): boolean;
  /** Region and player specific debug command (rat lab, forced rat states). Returns undefined for an unknown command. */
  regionCommand(cmd: string, args?: unknown): unknown;
  /** Subscribe to every game event; used to fill the events() log. Returns unsubscribe. */
  onAnyEvent(fn: (type: string, data: unknown) => void): () => void;
  /** Injects input through the action layer (same path as physical devices). Throws on an unknown action. */
  injectInput(action: string, value: unknown): void;
  /** Currently active actions, for state(). */
  activeActions(): string[];
  /** Simulated seconds, for event timestamps. */
  now(): number;
  /** Lockstep on or off (FixedStepLoop, P2-093). */
  setLockstep(on: boolean): void;
  /** The sim clock: seconds, steps, render frames, paused, lockstep, time scale. */
  clock(): SimClock;
  /** Starts a mission by id (loads its region, places the rat, starts the objective graph). Rejects for an unknown id. */
  startMission(id: string, opts?: { checkpoint?: number; seed?: number; newGame?: boolean; story?: boolean }): Promise<void>;
  /** Mission control commands (`state`, `complete`, `fail`, `restart`, `skipDialogue`, `save`, `resetSave`, `abandon`, `lines`). */
  missionCommand(cmd: string, args?: Record<string, unknown>): unknown;
  /** UI commands: `state`, `demoObjective`, `light` (see main.ts). */
  uiCommand(cmd: string, args?: Record<string, unknown>): unknown;
  /** Current mission id, status and objective for `state()`. */
  missionFacts(): { id: string | null; status: string; objective: string | null };
  /** P2-032: the cutscene playing (id, shot, seconds in), or null. */
  cutsceneFacts?(): { id: string; shot: string | null; t: number; shotT?: number } | null;
  /** P2B-011: the audio probe (`state`, `log`, `meter`); read only. */
  audioCommand?(cmd: string, args?: Record<string, unknown>): unknown;
  /** P5-055: the gameplay VFX kit's probe (`state`, `reduced`, `clear`, `resetFace`). */
  fxCommand?(cmd: string, args?: Record<string, unknown>): unknown;
}

/** What the player system tells the debug API (a subset of PlayerSnapshot). */
export interface PlayerFacts {
  pos: [number, number, number];
  /** P4-010: the rat variant the player is (haru; young_tetsu in a flashback, `MissionDef.playAs`). */
  variant?: string;
  yaw: number;
  grounded: boolean;
  ratState?: string;
  mode?: string;
  stamina?: number;
  exhausted?: boolean;
  carrying?: string | null;
  carryingBulky?: boolean;
  squeakCooldown?: number;
  focus?: string | null;
  /** P5-031: the hold to use under way (a valve wheel), or null. */
  hold?: { id: string; k: number } | null;
  /** Tucked into a hide spot (the hide verb) and which one. */
  hidden?: boolean;
  hideSpot?: string | null;
  /** Light level 0..1 at the rat (10 Hz sample, src/systems/light.ts). */
  light?: number;
  /** Reared up on the hind legs (P2-056). */
  reared?: boolean;
  /** P2-057/058: speed effect 0 to 1, the last landing, the stun left (s), knocked out, double jumps left. */
  speedFx?: number;
  lastLanding?: { height: number; kind: string; speed: number; soft: boolean } | null;
  stun?: number;
  knockedOut?: boolean;
  airJumps?: number;
  /** P3-002: seconds since a kickable wall touch in the air (inside the kick window), else null. */
  wallTouch?: number | null;
  /** P2-022: the flow zone waded in (or null), the water over the feet (m), the speed the water carries the rat at. */
  wading?: string | null;
  waterDepth?: number;
  waterCarry?: [number, number];
  /** P3-006: health pips now, the max (3, 4 with Onigiri Bite) and whether a fight keeps the HUD pips up. */
  health?: { pips: number; max: number; fight: boolean };
  /** P3-014: Haru's combat act now (none, dodge, bite, lunge, recover), its time and the time since the last dodge ended. */
  combat?: { act: string; t: number; sinceDodge: number | null; lock?: string | null; chain?: number; counter?: boolean; perfect?: boolean };
  /** P5-012: the bottle-cap shield's guard. */
  shield?: { equipped: boolean; up: boolean; upT: number | null; window: number; blocks: number; perfects: number };
}

export interface NezumiDebugState {
  scene: string;
  mission?: string;
  /** starting, running, complete or failed. */
  missionStatus?: string;
  region?: string;
  objective?: string;
  player?: {
    pos: [number, number, number];
    /** P4-010: the rat variant the player is: haru, or young_tetsu in a flashback (`MissionDef.playAs`). */
    variant?: string;
    hidden: boolean;
    detected: boolean;
    grounded?: boolean;
    yaw?: number;
    ratState?: string;
    /** Verb mode: ground, air, hang, mantle, climb, squeeze, gnaw. */
    mode?: string;
    stamina?: number;
    exhausted?: boolean;
    carrying?: string | null;
    carryingBulky?: boolean;
    squeakCooldown?: number;
    focus?: string | null;
    /** P5-031: the hold to use under way (a valve wheel): its interactable and 0..1 of it, or null. */
    hold?: { id: string; k: number } | null;
    /** Id of the hide spot the rat is tucked into, or null. */
    hideSpot?: string | null;
    /** How lit the rat is, 0 (dark) to 1 (lit); 10 Hz sample. */
    light?: number;
    /** Reared up on the hind legs (P2-056): looks over things, 1.3x as easy to see. */
    reared?: boolean;
    /** Speed effect 0 to 1 (P2-057): 1 at a gallop of 2.2 m/s or more (camera pull back, dust every stride). */
    speedFx?: number;
    /** The last landing (P2-058): fall height (m), kind (normal, roll, crouch, hard, knockout), touch down speed, soft (sneak held). */
    lastLanding?: { height: number; kind: string; speed: number; soft: boolean } | null;
    /** A hard landing's stun left (s), and knocked out (waiting for the restart). */
    stun?: number;
    knockedOut?: boolean;
    /** Double jumps left in this air time (P2-057). */
    airJumps?: number;
    /** P3-002: seconds since the rat touched a wall it can kick off now (in the air, inside the 0.15 s window), else null. */
    wallTouch?: number | null;
    /** P2-022: the water flow zone the rat is wading in (null when dry), the depth over the feet (m), its carried speed (m/s). */
    wading?: string | null;
    waterDepth?: number;
    waterCarry?: [number, number];
    /** The active movement preset (P2-101): weighty, balanced or snappy. The autopilot plans its stops with it (P2-106). */
    movePreset?: string;
    /** P3-006: health pips now and the max (3; 4 with Onigiri Bite), and whether a fight keeps the HUD pips up. */
    health?: { pips: number; max: number; fight: boolean };
    /** P3-014: the combat act now (none, dodge, bite, lunge, recover), its time, the time since the last dodge ended (s). */
    combat?: { act: string; t: number; sinceDodge: number | null; lock?: string | null; chain?: number; counter?: boolean; perfect?: boolean };
    shield?: { equipped: boolean; up: boolean; upT: number | null; window: number; blocks: number; perfects: number };
  };
  /** Rapier collider debug draw is on. */
  colliders?: boolean;
  colliderCount?: number;
  fps: number;
  /** Actions currently down or non-zero (from the action layer). */
  input?: string[];
  /** P2-032: a cutscene is playing (the autopilot waits for it or holds confirm to skip). */
  cutscene?: { id: string; shot: string | null; t: number; shotT?: number };
}

/** The sim clock as scripts see it (`debug.clock()`, `debug.frames(n)`). */
export interface SimClock {
  /** Simulated seconds (whole steps). */
  t: number;
  steps: number;
  /** Render frames since boot. */
  frame: number;
  paused: boolean;
  lockstep: boolean;
  scale: number;
}

export interface PerfResult {
  /** Mean rate of the rAF interval, capped by the display (60 Hz): a secondary column since P2-118. */
  avgFps: number;
  /** p95 of the rAF interval (ms), not the work in the frame; see cpuMs and gpuMs. */
  p95FrameMs: number;
  /** CPU time inside the frame (update plus render submit), p50, p95, max in ms (P2-118). */
  cpuMs: FrameStats | null;
  /** GPU time of the frame's GL work (EXT_disjoint_timer_query_webgl2), or null with gpuNote saying why. */
  gpuMs: FrameStats | null;
  gpuNote: string | null;
  frames: number;
  gpuDropped: number;
  gpuSkipped: number;
  gpuLatencyFrames: number;
  /** The debug busy loop per frame (ms) that was on during the window, 0 normally. */
  slowFrameMs: number;
  drawCalls: number;
  triangles: number;
  textures: number;
  /** Estimated resident texture MB incl. render targets (src/debug/textureMemory.ts); -1 if the probe is off. */
  textureMB: number;
  /** Live GL texture objects with storage. */
  glTextures: number;
  /** Renderbuffer MB (depth, multisample), not in textureMB. */
  renderbufferMB: number;
  /** Five biggest textures, `MB WxH`. */
  textureTop: string[];
}

export interface NezumiApi {
  ready: boolean;
  version: string;
  debug: {
    state(): NezumiDebugState;
    setCamera(pose: string | { pos: [number, number, number]; target: [number, number, number] }): void;
    setTime(time: string): void;
    setWeather(weather: string): void;
    timeScale(n: number): void;
    /**
     * Lockstep (P2-093): every render frame runs exactly `timeScale` steps of sim whatever the frame took, so a loaded page
     * runs slower instead of catching up in bursts. Pass true or false to set it, nothing to read it. Scenario option
     * `lockstep: true` (URL `lockstep=1`) turns it on before the scenario's first step. Verify and debug only.
     */
    lockstep(on?: boolean): boolean;
    /** The sim clock (seconds, steps, render frames, paused, lockstep, scale). */
    clock(): SimClock;
    /**
     * Resolves right after `n` more render frames (their steps, pose and render) and before the next one, with the clock.
     * With lockstep on, a script that waits on frames and sets input in between steers the same steps on every run.
     */
    frames(n?: number): Promise<SimClock>;
    /**
     * Measures `ms` of frames: rAF rate (fps, secondary) plus CPU and GPU frame time in ms (p50, p95, max, P2-118), draw
     * calls, triangles and texture memory.
     */
    perf(ms: number): Promise<PerfResult>;
    /** Negative control (P2-118): a busy loop of `ms` inside every frame's update (0 turns it off, max 1000). URL `slowframe=25`. */
    slowFrame(ms: number): number;
    events(): Array<{ t: number; w?: number; type: string; data?: unknown }>;
    hud(visible: boolean): void;
    /** Rapier collider debug draw. Pass true/false to set it, nothing to read it. Returns the current state. */
    colliders(visible?: boolean): boolean;
    /** Debug only: moves the player to a named region anchor (default 'start'). Autopilot must not use this. */
    respawn(anchor?: string): boolean;
    /** Region specific commands: `region('hero', {...})` in rat_lab, `region('playerState', {state})` for forced rat states. Returns the command's result. */
    region(cmd: string, args?: unknown): unknown;
    /**
     * Sets an action's value through the action layer, exactly like a device would. Buttons: true/false.
     * Axes (move, look): [x, y]. Values stay held until set to false / 0 / null, so release explicitly.
     * Setting then releasing between two frames is still seen as one press.
     */
    input(action: string, value: boolean | number | null | [number, number] | { x: number; y: number }): void;
    screenshotPoses(): string[];
    /** `checkpoint` is 1-based: start as if that checkpoint of the mission was reached. */
    startMission(id: string, opts?: { checkpoint?: number; seed?: number; newGame?: boolean; story?: boolean }): Promise<void>;
    /** Mission control: `state`, `complete {id}`, `fail {reason}`, `restart`, `skipDialogue`, `save`, `resetSave`, `abandon`, `lines` (lines shown outside their objectives, P2-116). Returns the command's result. */
    mission(cmd: string, args?: Record<string, unknown>): unknown;
    /**
     * UI state and helpers. `ui('state')`: screen (title, play, pause, results), the open menu page with its rows and values,
     * the HUD, settings and key bindings. `ui('demoObjective', {title, text, step, total, anchor?, progress?})` shows an
     * objective without a mission (null clears it), `ui('light', {v})` sets the light gem.
     */
    ui(cmd: string, args?: Record<string, unknown>): unknown;
    /**
     * P2B-011, read only (the autopilot may use it): `audio('state')` the mix (context, listener, loops, one-shots of the
     * last 5 s, reverb, music, master meter), `audio('log')` every sfx, loop, ambience, music and context event since the
     * last call (clears it), `audio('meter')` RMS and peak dBFS of the master bus over the last 1 s. VERIFY.md has the fields.
     * P2B-013: `audio('reverbOffline', {kind})` renders a click through a space's IR offline (a promise of its RT60 and
     * tail), `audio('reverbResetPeak')` restarts the most-convolvers count. P2B-014: `audio('occlusion', {reset?})` the
     * occlusion rays and CPU per frame. P2B-016/017: `audio('musicCpu', {reset?})` the music's own CPU a frame (P3-043:
     * with the longest slice's last piece and the longest piece), `audio('retimePiece', {id, index})` that piece's work
     * timed again (ms, the fastest of 3),
     * `audio('musicOffline', {ids, gains?, loops?})` placeholder stems rendered offline dry and through the master limiter
     * (a promise of their peaks), `audio('emit', {id, gain?, pos?})` staging only: plays an sfx event as the game would. P7-195:
     * `audio('buses', {window?})` each mix bus's RMS and peak dBFS (read only).
     */
    audio(cmd: 'state' | 'log' | 'voiceFiles' | 'meter' | 'buses' | 'reverbOffline' | 'reverbResetPeak' | 'occlusion' | 'musicCpu' | 'retimePiece' | 'musicOffline' | 'emit', args?: Record<string, unknown>): unknown;
    /** P5-055 the gameplay VFX kit: `fx('state')` (live particles, bursts, face rule stats), `fx('reduced', {on})` (null: the media query), `clear`, `resetFace`. */
    fx(cmd: 'state' | 'reduced' | 'clear' | 'resetFace', args?: Record<string, unknown>): unknown;
    loadRegion(id: string, variant?: Record<string, string>): Promise<void>;
    autopilot(
      id: string,
      opts?: { timeScale?: number; timeoutMs?: number; stallMs?: number; slowCap?: number; stopAtObjective?: string },
    ): Promise<{ ok: boolean; ms: number; reason?: string; detections: number }>;
    /**
     * P2-016: the autopilot's cook step on the open cooking minigame (or one that opens within `waitOpen` frames): aims for
     * `grade` and closes the final card, through the action layer only. Resolves with the grade and score it got.
     */
    /**
     * P3-014: the input only fight bot against the Dobu-kai rivals of the current region (`src/debug/autopilot/fightBot.ts`):
     * face, dodge the telegraphed strike, lunge in the 0.3 s after the roll. Resolves when every rival is beaten (ok), Haru
     * is knocked out or `timeout` sim s (default 60) ran out; quotes the sim time, pips left and the presses.
     */
    fightBot(opts?: { timeout?: number }): Promise<{ ok: boolean; reason?: string; sim: number; pips: number | null; max: number | null; beaten: number; dodges: number; lunges: number; bites: number; log: string[] }>;
    /**
     * P5-028: the scripted boss bot (`src/debug/autopilot/gonzoBot.ts`, input only): plays one phase of Gonzo's fight (the
     * brain started with `region('gonzo', {op: 'brain', phase})`); `untilRetry` ends at the first retry after a knock out.
     * Quotes the sim time, pips lost, knock outs, retries and the presses. P5-031: `profile` exact (default, P5-028's skilled),
     * skilled, average, novice (the fairness profiles: 0.2, 0.35, 0.6 s reaction and more fumbles) or helpless (P5-028's
     * novice); `toEnd` plays on to the end of the fight with valves A and B; `seed`, `maxKnockouts`, `maxPhaseKnockouts`,
     * `swimLeg` (a swim in phase 3's flood); the result adds the phases played, the valve holds and the seconds swum.
     */
    gonzoBot(opts: import('./autopilot/gonzoBot').GonzoBotOptions): Promise<import('./autopilot/gonzoBot').GonzoBotResult>;
    /**
     * P6-034: the scripted boss bot for Shiro's fight (`src/debug/autopilot/shiroBot.ts`, input only): plays one phase of it (the brain started
     * with `region('shiroBoss', {op: 'brain', phase, placeHaru, seed})`): phase 1 baits his pounces into the tank's legs, phase 2 gnaws
     * the three bolts, phase 3 catches the tail in the window and holds the band. `profile` exact (default), skilled, average, novice
     * (0.2, 0.35, 0.6 s reaction) or helpless (`untilRetry`); `seed` is the bot's (the fight's seed is the brain's), `toEnd`, `timeout`.
     * Quotes the sim time, pips lost, knock outs, dodges and each phase's tells and gaps.
     */
    shiroBot(opts: import('./autopilot/shiroBot').ShiroBotOptions): Promise<import('./autopilot/shiroBot').ShiroBotResult>;
    cook(opts: { grade: 'S' | 'A' | 'B' | 'C'; waitOpen?: number }): Promise<{ ok: boolean; grade: string | null; score: number | null; steps: Array<{ kind: string; score: number; grade: string }>; frames: number; reason?: string }>;
  };
}

declare global {
  interface Window {
    __nezumi?: NezumiApi;
  }
}

export const frameStats = { fps: 60, lastFrameMs: 16.6 };

/** Scripts waiting on render frames (`debug.frames`), resolved by `debugFrameDone` at the end of each frame. */
const frameWaiters: Array<{ left: number; resolve: () => void }> = [];

/** Called by the render loop after every frame (steps, pose, render). */
export function debugFrameDone(): void {
  for (let i = frameWaiters.length - 1; i >= 0; i--) {
    const w = frameWaiters[i] as { left: number; resolve: () => void };
    if (--w.left <= 0) {
      frameWaiters.splice(i, 1);
      w.resolve();
    }
  }
}

const MAX_EVENTS = 600;
/** Too chatty for the log: sound requests (the noise events carry the same facts). */
const UNLOGGED_EVENTS = new Set(['sfx:play']);

type AutopilotModule = typeof import('./autopilot');
let autopilotModule: AutopilotModule | null = null;
let autopilotLoading: Promise<AutopilotModule> | null = null;

/**
 * P5-107: the autopilot chunk (the bots), loaded once. A bot call on a loaded chunk starts in the same frame as the call;
 * the first call used to wait for the chunk (and every call for an `import()` hop), a wall time gap in which lockstep
 * frames ran on, so the first boss bot run in a page started some steps later than the next ones under load. The debug
 * boot awaits this before `ready`.
 */
export function preloadAutopilot(): Promise<AutopilotModule> {
  return (autopilotLoading ??= import('./autopilot').then((m) => (autopilotModule = m)));
}

/** Runs `fn` on the autopilot chunk: at once when it is loaded, else after the load. */
function withAutopilot<T>(fn: (m: AutopilotModule) => Promise<T>): Promise<T> {
  return autopilotModule ? fn(autopilotModule) : preloadAutopilot().then(fn);
}

export function installDebugApi(host: DebugHost, version: string): NezumiApi {
  // `w`: performance.now() when the event fired (P2-113: wall clock timings such as the caught flow's catch to control).
  const log: Array<{ t: number; w: number; type: string; data?: unknown }> = [];
  host.onAnyEvent((type, data) => {
    if (UNLOGGED_EVENTS.has(type)) return;
    const w = Math.round(performance.now() * 10) / 10;
    log.push(data === undefined ? { t: host.now(), w, type } : { t: host.now(), w, type, data });
    // VERIFY.md contract: mission events are also listed under their own type (start, objective_complete, checkpoint, complete, fail ...).
    if (type === 'mission:event') {
      const m = data as { type?: string; data?: unknown } | undefined;
      if (m && typeof m.type === 'string') log.push(m.data === undefined ? { t: host.now(), w, type: m.type } : { t: host.now(), w, type: m.type, data: m.data });
    }
    while (log.length > MAX_EVENTS) log.shift();
  });

  const samples: number[] = [];

  const api: NezumiApi = {
    ready: false,
    version,
    debug: {
      state: () => {
        const p = host.playerSnapshot();
        const m = host.missionFacts();
        return {
          scene: host.getScene(),
          ...(m.id ? { mission: m.id, missionStatus: m.status, ...(m.objective ? { objective: m.objective } : {}) } : {}),
          region: host.getRegion(),
          fps: Math.round(frameStats.fps),
          input: host.activeActions(),
          colliders: host.colliderDebug(),
          colliderCount: host.colliderCount(),
          ...(host.cutsceneFacts?.() ? { cutscene: host.cutsceneFacts() as { id: string; shot: string | null; t: number; shotT?: number } } : {}),
          ...(p
            ? {
                player: {
                  pos: p.pos,
                  ...(p.variant ? { variant: p.variant } : {}),
                  hidden: p.hidden === true,
                  detected: false,
                  grounded: p.grounded,
                  yaw: p.yaw,
                  // P2-101: the active movement preset (Controls "Movement feel", region('movePreset'), URL move=).
                  movePreset: movePresetName(),
                  ...(p.ratState ? { ratState: p.ratState } : {}),
                  ...(p.mode ? { mode: p.mode } : {}),
                  ...(p.stamina !== undefined ? { stamina: p.stamina, exhausted: p.exhausted ?? false } : {}),
                  ...(p.carrying !== undefined ? { carrying: p.carrying, carryingBulky: p.carryingBulky ?? false } : {}),
                  ...(p.squeakCooldown !== undefined ? { squeakCooldown: p.squeakCooldown } : {}),
                  ...(p.focus !== undefined ? { focus: p.focus } : {}),
                  ...(p.hold !== undefined ? { hold: p.hold } : {}),
                  ...(p.hideSpot !== undefined ? { hideSpot: p.hideSpot } : {}),
                  ...(p.light !== undefined ? { light: p.light } : {}),
                  ...(p.reared !== undefined ? { reared: p.reared } : {}),
                  ...(p.speedFx !== undefined ? { speedFx: p.speedFx } : {}),
                  ...(p.lastLanding !== undefined ? { lastLanding: p.lastLanding } : {}),
                  ...(p.stun !== undefined ? { stun: p.stun, knockedOut: p.knockedOut ?? false } : {}),
                  ...(p.airJumps !== undefined ? { airJumps: p.airJumps } : {}),
                  ...(p.wallTouch !== undefined ? { wallTouch: p.wallTouch } : {}),
                  ...(p.wading !== undefined ? { wading: p.wading, waterDepth: p.waterDepth ?? 0, waterCarry: p.waterCarry ?? [0, 0] } : {}),
                  ...(p.health ? { health: { ...p.health } } : {}),
                  ...(p.combat ? { combat: { ...p.combat } } : {}),
                  ...(p.shield ? { shield: { ...p.shield } } : {}),
                },
              }
            : {}),
        };
      },
      setCamera: (pose) => {
        if (typeof pose === 'string') {
          if (!host.setNamedCamera(pose)) throw new Error(`unknown camera pose: ${pose}`);
          return;
        }
        host.setCamera(pose);
      },
      setTime: (t) => host.setTime(t),
      setWeather: (w) => host.setWeather(w),
      timeScale: (n) => host.setTimeScale(n),
      lockstep: (on) => {
        if (typeof on === 'boolean') host.setLockstep(on);
        return host.clock().lockstep;
      },
      clock: () => host.clock(),
      frames: (n = 1) =>
        new Promise((resolve) => {
          frameWaiters.push({ left: Math.max(1, Math.floor(n)), resolve: () => resolve(host.clock()) });
        }),
      perf: (ms) =>
        new Promise((resolve) => {
          samples.length = 0;
          startRecording();
          const start = performance.now();
          const tick = (): void => {
            samples.push(frameStats.lastFrameMs);
            if (performance.now() - start < ms) return void requestAnimationFrame(tick);
            stopRecording();
            let drainLeft = 30;
            const drain = (): void => {
              if (stillDraining() && drainLeft-- > 0) return void requestAnimationFrame(drain);
              finish();
            };
            requestAnimationFrame(drain);
          };
          const finish = (): void => {
            const sorted = [...samples].sort((a, b) => a - b);
            const avg = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
            const info = host.renderer.info;
            const mem = textureMemory();
            resolve({
              ...probeResult(),
              slowFrameMs: slowFrameMs(),
              avgFps: 1000 / Math.max(0.001, avg),
              p95FrameMs: sorted[Math.floor(sorted.length * 0.95)] ?? avg,
              drawCalls: info.render.calls,
              triangles: info.render.triangles,
              textures: info.memory.textures,
              textureMB: mem.textureMB,
              glTextures: mem.glTextures,
              renderbufferMB: mem.renderbufferMB,
              textureTop: mem.top,
            });
          };
          requestAnimationFrame(tick);
        }),
      slowFrame: (ms) => setSlowFrame(ms),
      events: () => log.map((e) => ({ ...e })),
      hud: (v) => host.setHudVisible(v),
      colliders: (v) => (v === undefined ? host.colliderDebug() : host.setColliderDebug(v)),
      respawn: (anchor) => host.respawn(anchor),
      region: (cmd, args) => host.regionCommand(cmd, args),
      input: (action, value) => host.injectInput(action, value),
      screenshotPoses: () => host.cameraPoses(),
      startMission: (id, opts) => host.startMission(id, opts),
      mission: (cmd, args) => host.missionCommand(cmd, args),
      ui: (cmd, args) => host.uiCommand(cmd, args),
      audio: (cmd, args) => {
        if (!host.audioCommand) throw new Error('audio probe not available');
        return host.audioCommand(cmd, args);
      },
      fx: (cmd, args) => {
        if (!host.fxCommand) throw new Error('fx probe not available');
        return host.fxCommand(cmd, args);
      },
      loadRegion: (id, variant) => host.loadRegion(id, variant),
      autopilot: (id, opts) => withAutopilot((m) => m.runAutopilot(api.debug, id, opts)),
      cook: (opts) => withAutopilot((m) => m.runCookBot(api.debug, opts.grade, opts.waitOpen !== undefined ? { waitOpen: opts.waitOpen } : {})),
      fightBot: (opts) => withAutopilot((m) => m.runFightBot(api.debug, opts ?? {})),
      gonzoBot: (opts) => withAutopilot((m) => m.runGonzoBot(api.debug, opts)),
      shiroBot: (opts) => withAutopilot((m) => m.runShiroBot(api.debug, opts)),
    },
  };
  window.__nezumi = api;
  return api;
}
