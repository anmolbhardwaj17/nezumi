import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { PhysicsWorld } from '../../physics/world';
import { PlayerSystem } from '../../actors/player/player';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import type { BuiltRegion } from '../../world/region';
import type { MissionFacts } from '../runtime/mission';
import type { VerbContext } from '../../actors/player/verbs';
import type { SwingCord } from '../../systems/swing';
import { Pilot, type PilotDeps } from '../../debug/autopilot/runner';
import type { AutopilotDebug, AutopilotResult, GustSnapshot, Step } from '../../debug/autopilot/types';
import { Gusts, gustSeek, gustStateAt } from '../../systems/gusts';

/**
 * Headless route runs (P2-067, from the P2-143 / P2-066 harness in M01.pipe.test.ts): the real Pilot and player in a built
 * region's colliders, climbables, poles and balance lines, no renderer, no mission. Each control tick lasts whole render frames
 * of a loaded page: 16 to `maxFrameMs` of wall time each, worth (frame x time scale) of sim capped at 12 steps
 * (src/core/loop.ts), as on a mission page run at time scale 4 beside other work. Test helper only (vitest imports it).
 */
export interface DriveTrace {
  /** Player modes in order (each change). */
  modes: string[];
  maxY: number;
  landings: Array<{ height: number; kind: string; at: Vec3Tuple }>;
  /** Where the feet were when a balance line was taken. */
  balanceOn: Vec3Tuple[];
  /** Lowest feet height seen while over `watch` (a box the route must never come down into), or null. */
  dipped: Vec3Tuple | null;
  /** Sim seconds the run took. */
  t: number;
  /** Each mode change with where the feet were (for failure messages). */
  path: string[];
}

export interface DriveOptions {
  region: BuiltRegion;
  anchors: Record<string, { pos: Vec3Tuple }>;
  start: Vec3Tuple;
  yaw: number;
  seed: number;
  scale: number;
  maxFrameMs: number;
  /** Fails the trace (`dipped`) when the feet go under `y` inside this x/z box (a drop the route must not take). */
  watch?: { x0: number; x1: number; z0: number; z1: number; y: number };
  /** Called after every fixed step (a probe for tests that need the player's own state). */
  probe?: (player: PlayerSystem, t: number) => void;
  /** P3-034: a gadget in the player's slot (the Thread-Line: the region's hooks and zip lines work). */
  gadget?: string;
  /**
   * P4-053: the region's wind gusts blow (its `gusts` zones on a region clock that starts at `clock` s and runs with the sim):
   * the player reads the push and the bot reads `region('gusts')` as in a mission.
   */
  gusts?: { clock: number };
  /**
   * P5-106: the mission clock when the route starts (s, default 0), as a mission page where the bot starts some way into the
   * mission (its boot, a checkpoint). The clock still runs in 1/60 s steps from there, so its float sums round as on that page.
   */
  clock0?: number;
}

const DT = 1 / 60;

/** Deterministic random numbers for the frame lengths. */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function driveRoute(steps: Step[], o: DriveOptions): Promise<{ r: AutopilotResult; tr: DriveTrace; end: Vec3Tuple }> {
  const rnd = mulberry(o.seed);
  const built = o.region;
  const phys = new PhysicsWorld();
  phys.addStatics(built.colliders);
  phys.step(DT);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const cords: SwingCord[] = [...(built.swingCords ?? [])];
  const ctx: VerbContext = {
    bus,
    climbables: built.climbables ?? [],
    poles: built.poles ?? [],
    balanceLines: built.balanceLines ?? [],
    squeezeGaps: built.squeezeGaps ?? [],
    gnawables: [],
    interactables: [],
    props: null,
    hideSpots: [],
    killVolumes: [],
    // P3-034: the Thread-Line's hooks, zip lines and the cords it makes at run time.
    hooks: built.hooks ?? [],
    zipLines: built.zipLines ?? [],
    slides: built.slides ?? [],
    launchers: built.launchers ?? [],
    swingCords: cords,
    addSwingCord: (c) => {
      cords.push(c);
      return () => void cords.splice(cords.indexOf(c), 1);
    },
  };
  // P4-053: the gusts on a region clock that runs with the sim (the settle steps below run before it starts).
  const gusts = o.gusts && built.gusts && built.gusts.length > 0 ? new Gusts(built.gusts) : null;
  let gustClock = o.gusts?.clock ?? 0;
  let gustRun = false;
  if (gusts) ctx.gust = (f) => (gustRun ? gusts.at(f, gustClock) : null);
  const gustSnap = (): GustSnapshot | null =>
    gusts
      ? {
          clock: gustClock,
          zones: gusts.zones.map((z) => {
            const st = gustStateAt(z, gustClock);
            return { id: z.id, phase: st.phase, level: st.level, start: st.start, end: st.end, nextWarning: gustSeek(z, gustClock, 'warning'), min: z.min, max: z.max };
          }),
        }
      : null;
  const player = new PlayerSystem(phys, input, o.start, o.yaw, 'haru', ctx);
  if (o.gadget) player.setGadget(o.gadget);
  const tr: DriveTrace = { modes: [], maxY: -1, landings: [], balanceOn: [], dipped: null, t: 0, path: [] };
  let t = 0;
  let done = false;
  let mode = 'ground';
  let lastLanding: unknown = null;
  const step = (): void => {
    input.poll(DT);
    player.preStep(DT);
    phys.step(DT);
    player.postStep(DT);
    input.endStep();
    t += DT;
    if (gustRun) gustClock += DT;
    const s = player.snapshot();
    if (s.mode !== mode) {
      tr.modes.push(s.mode);
      tr.path.push(`${s.mode}@${s.pos.map((n) => n.toFixed(2)).join(',')}`);
      if (s.mode === 'balance') tr.balanceOn.push([...s.pos]);
    }
    mode = s.mode;
    tr.maxY = Math.max(tr.maxY, s.pos[1]);
    if (s.lastLanding && s.lastLanding !== lastLanding && JSON.stringify(s.lastLanding) !== JSON.stringify(lastLanding)) {
      lastLanding = s.lastLanding;
      tr.landings.push({ height: s.lastLanding.height, kind: s.lastLanding.kind, at: [...s.pos] });
    }
    o.probe?.(player, t - clock0);
    const w = o.watch;
    if (w && !tr.dipped && s.pos[0] > w.x0 && s.pos[0] < w.x1 && s.pos[2] > w.z0 && s.pos[2] < w.z1 && s.pos[1] < w.y) tr.dipped = [...s.pos];
  };
  const clock0 = o.clock0 ?? 0;
  for (let i = 0; i < 30; i++) step();
  t = clock0;
  gustRun = true;
  let scaleNow = o.scale;
  let acc = 0;
  let wall = 0;
  const facts = (): MissionFacts =>
    ({ id: 'X', title: 'X', status: done ? 'complete' : 'running', objective: { id: 'o', text: '', type: 'reach', region: null }, active: [], done: [], counts: { done: 0, total: 1 }, elapsed: t, detections: 0, timesCaught: 0, retries: 0, lastFail: null, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }) as MissionFacts;
  const dbg: AutopilotDebug = {
    input: (a, v) => {
      if (a === 'move' || a === 'look') {
        const xy = Array.isArray(v) ? v : [0, 0];
        input.inject(a, [xy[0] ?? 0, xy[1] ?? 0]);
      } else input.inject(a, v === true || (typeof v === 'number' && v > 0));
    },
    state: () => {
      const s = player.snapshot();
      return { scene: 'test', mission: 'X', region: built.id, fps: 60, player: { pos: s.pos, yaw: s.yaw, hidden: false, detected: false, grounded: s.grounded, mode: s.mode, movePreset: DEFAULT_MOVE_PRESET } };
    },
    events: () => [],
    region: (cmd, a) => {
      if (cmd === 'cameraYaw') return player.rig.moveBase;
      if (cmd === 'aiState') return [];
      if (cmd === 'anchorPos') return o.anchors[(a as { name: string }).name]?.pos ?? null;
      if (cmd === 'gadget') return player.gadgetInfo();
      if (cmd === 'swing') return { swing: player.swingInfo() };
      if (cmd === 'gusts') return gustSnap();
      return null;
    },
    mission: () => facts(),
    timeScale: (s?: number) => void (s !== undefined && (scaleNow = s)),
    startMission: async () => undefined,
  };
  const deps: PilotDeps = {
    wall: () => wall,
    sleep: async (ms) => {
      let left = ms;
      do {
        const f = 16 + rnd() * (o.maxFrameMs - 16);
        wall += f;
        left -= f;
        acc += Math.min(f / 1000, 0.25) * scaleNow;
        let n = 0;
        while (acc >= DT && n < 12) {
          step();
          acc -= DT;
          n++;
        }
        if (n === 12) acc = 0;
      } while (left > 0);
    },
  };
  const r = await new Pilot(dbg, { timeScale: o.scale }, deps).run('X', { steps: [...steps, { kind: 'waitUntil', label: 'the end', test: () => (done = true) }] });
  tr.t = t - clock0;
  return { r, tr, end: player.snapshot().pos };
}

/** Frame timings: time scale 4 with frames up to 100 and 40 ms, time scale 2 with frames up to 60 ms. */
export const LOADED_TIMINGS: ReadonlyArray<readonly [number, number]> = [
  [4, 100],
  [4, 40],
  [2, 60],
];
