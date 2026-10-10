import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { PlayerSystem } from '../../actors/player/player';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { den } from '../../world/regions/den/index';
import { BRIDGE, DEN_ANCHORS, TRENCH } from '../../world/regions/den/layout';
import type { MissionFacts } from '../runtime/mission';
import type { VerbContext } from '../../actors/player/verbs';
import type { ColliderDesc } from '../../physics/colliders';
import { Pilot, type PilotDeps } from '../../debug/autopilot/runner';
import type { AutopilotDebug, Step } from '../../debug/autopilot/types';
import { M01_SOLUTION } from './M01.solution';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const DT = 1 / 60;
let colliders: ColliderDesc[] = [];

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  colliders = (await den.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' })).colliders;
});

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

/** The pipe retry's inner steps of the M01 solution (beat 4), without the screenshot. */
function pipeSteps(): Step[] {
  const r = M01_SOLUTION.steps.find((s) => s.kind === 'retry' && s.steps.some((x) => x.kind === 'jump'));
  if (!r || r.kind !== 'retry') throw new Error('no pipe crossing in the M01 solution');
  return r.steps.filter((s) => s.kind !== 'shot');
}

/**
 * The real Pilot and player in the den's colliders. Each control tick lasts whole render frames of a loaded page: 16 to
 * `maxFrameMs` of wall time each, worth (frame x time scale) of sim capped at 12 steps (src/core/loop.ts), as on a mission
 * page run at time scale 4 beside other work.
 */
async function cross(seed: number, scale: number, maxFrameMs: number, start: 'stall' | 'checkpoint') {
  const rnd = mulberry(seed);
  const phys = new PhysicsWorld();
  phys.addStatics(colliders);
  phys.step(DT);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [], props: null, hideSpots: [], killVolumes: [] };
  const bw = DEN_ANCHORS['a_bridge_west']?.pos ?? [0, 0, 0];
  // From the stall cheese (the bot's way in) facing north, or from the checkpoint after a fall (the anchor, facing east).
  const player = start === 'stall' ? new PlayerSystem(phys, input, [-0.3, 0, 1.4], Math.PI, 'haru', ctx) : new PlayerSystem(phys, input, [bw[0], 0, bw[2]], Math.PI / 2, 'haru', ctx);
  let t = 0;
  let fell = false;
  let done = false;
  let takeoff: number[] | null = null;
  let landing: number[] | null = null;
  let mode = 'ground';
  const step = (): void => {
    input.poll(DT);
    player.preStep(DT);
    phys.step(DT);
    player.postStep(DT);
    input.endStep();
    t += DT;
    const s = player.snapshot();
    if (s.mode === 'air' && mode === 'ground' && !takeoff) takeoff = [...s.pos];
    if (s.mode === 'ground' && mode === 'air' && takeoff && !landing) landing = [...s.pos];
    mode = s.mode;
    if (s.pos[0] > TRENCH.x0 + 0.02 && s.pos[0] < TRENCH.x1 - 0.02 && s.pos[1] < -0.05) fell = true;
  };
  for (let i = 0; i < 30; i++) step();
  t = 0;
  let scaleNow = scale;
  let acc = 0;
  let wall = 0;
  const facts = (): MissionFacts => ({ id: 'X', title: 'X', status: fell ? 'failed' : done ? 'complete' : 'running', objective: { id: 'o', text: '', type: 'reach', region: null }, active: [], done: [], counts: { done: 0, total: 1 }, elapsed: t, detections: 0, timesCaught: 0, retries: 0, lastFail: null, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }) as MissionFacts;
  const dbg: AutopilotDebug = {
    input: (a, v) => {
      if (a === 'move' || a === 'look') {
        const xy = Array.isArray(v) ? v : [0, 0];
        input.inject(a, [xy[0] ?? 0, xy[1] ?? 0]);
      } else input.inject(a, v === true || (typeof v === 'number' && v > 0));
    },
    state: () => {
      const s = player.snapshot();
      return { scene: 'test', mission: 'X', region: 'den', fps: 60, player: { pos: s.pos, hidden: false, detected: false, grounded: s.grounded, mode: s.mode, movePreset: DEFAULT_MOVE_PRESET } };
    },
    events: () => [],
    region: (cmd, a) => {
      if (cmd === 'cameraYaw') return player.rig.moveRef.locked ?? player.rig.yaw;
      if (cmd === 'aiState') return [];
      if (cmd === 'anchorPos') return DEN_ANCHORS[(a as { name: string }).name]?.pos ?? null;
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
        const f = 16 + rnd() * (maxFrameMs - 16);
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
  const r = await new Pilot(dbg, { timeScale: scale }, deps).run('X', { steps: [...pipeSteps(), { kind: 'waitUntil', label: 'the end', test: () => (done = true) }] });
  return { r, fell, takeoff, landing, end: player.snapshot().pos };
}

describe('M01 pipe crossing on a loaded page (P2-143)', () => {
  // The old timed run up failed about 1 in 20 of these: a hop in place landed short and walked into the pipe's end
  // ("stuck 0.98 m from the target at 0.27,-0.00,-0.50"), or a hop while still turning east landed in the trench.
  it('hops at the take-off point, lands on the pipe on its line and walks across, whatever the frame timing', async () => {
    const runs: Array<[number, number, 'stall' | 'checkpoint']> = [];
    for (let s = 1; s <= 6; s++) runs.push([4, 100, s % 2 ? 'stall' : 'checkpoint'], [4, 40, s % 2 ? 'checkpoint' : 'stall'], [2, 60, s % 2 ? 'stall' : 'checkpoint']);
    let seed = 0;
    for (const [scale, frame, start] of runs) {
      const c = await cross(++seed, scale, frame, start);
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms from the ${start}`;
      expect(c.r.ok, `${where}: ${c.r.reason}`).toBe(true);
      expect(c.fell, where).toBe(false);
      // Takes off before the pipe's end (x 0.3) and lands on it, on its line (the pipe collider is 10 cm wide).
      expect(c.takeoff?.[0] ?? 9, where).toBeLessThan(BRIDGE.x0 - 0.04);
      expect(c.landing?.[0] ?? 0, where).toBeGreaterThan(BRIDGE.x0 + 0.03);
      expect(c.landing?.[1] ?? 0, where).toBeGreaterThan(BRIDGE.topH - 0.01);
      expect(Math.abs((c.landing?.[2] ?? 0) - BRIDGE.z), where).toBeLessThan(0.03);
      expect(c.end[0], where).toBeGreaterThan(BRIDGE.x1);
    }
  });
});
