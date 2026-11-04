import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { PlayerSystem } from '../../actors/player/player';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { den } from '../../world/regions/den/index';
import { BENCH_TOP, BRIDGE, DEN_ANCHORS, DEN_CLIMBABLES, LED_STRING, SHRINE, TRENCH } from '../../world/regions/den/layout';
import type { BuiltRegion } from '../../world/region';
import type { MissionFacts } from '../runtime/mission';
import type { VerbContext } from '../../actors/player/verbs';
import { Pilot, type PilotDeps } from '../../debug/autopilot/runner';
import type { AutopilotDebug, Step } from '../../debug/autopilot/types';
import { M01_SOLUTION } from './M01.solution';

const DT = 1 / 60;
let built: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await den.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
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

/** The inner steps of the solution's retry that holds a step matching `pick` (without its screenshots). */
function retrySteps(pick: (s: Step) => boolean): Step[] {
  const r = M01_SOLUTION.steps.find((s) => s.kind === 'retry' && s.steps.some(pick));
  if (!r || r.kind !== 'retry') throw new Error('no such retry in the M01 solution');
  return r.steps.filter((s) => s.kind !== 'shot');
}
/** The solution's steps from the first matching `from` up to (not including) the first matching `to` after it, no shots. */
function stepsBetween(from: (s: Step) => boolean, to: (s: Step) => boolean): Step[] {
  const all = M01_SOLUTION.steps;
  const i = all.findIndex(from);
  const j = all.findIndex((s, k) => k > i && to(s));
  if (i < 0 || j < 0) throw new Error('no such run of steps in the M01 solution');
  return all.slice(i, j).filter((s) => s.kind !== 'shot');
}

interface Trace {
  modes: string[];
  maxY: number;
  fell: boolean;
  landings: Array<{ height: number; kind: string }>;
  balanceOn: Array<{ x: number; z: number }>;
  /** Where the feet were when the rat came down from the air (to the ground or a line). */
  touch: Vec3Tuple[];
  /** Where the feet first went 5 cm under the floor over the drain (on the way down into it). */
  fellAt: Vec3Tuple | null;
  /** P5-106: the feet rose again in the air after coming down (the double jump fired), whatever height it reached. */
  rose: boolean;
}

/**
 * The real Pilot and player in the den's colliders, climbables and balance lines (P2-143 harness, P2-066 routes). Each
 * control tick lasts whole render frames of a loaded page: 16 to `maxFrameMs` of wall time each, worth (frame x time scale)
 * of sim capped at 12 steps (src/core/loop.ts), as on a mission page run at time scale 4 beside other work.
 */
async function drive(steps: Step[], start: Vec3Tuple, yaw: number, seed: number, scale: number, maxFrameMs: number) {
  const rnd = mulberry(seed);
  const phys = new PhysicsWorld();
  phys.addStatics(built.colliders);
  phys.step(DT);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const ctx: VerbContext = { bus, climbables: DEN_CLIMBABLES, balanceLines: built.balanceLines ?? [], squeezeGaps: built.squeezeGaps ?? [], gnawables: [], interactables: [], props: null, hideSpots: [], killVolumes: [] };
  const player = new PlayerSystem(phys, input, start, yaw, 'haru', ctx);
  const tr: Trace = { modes: [], maxY: -1, fell: false, landings: [], balanceOn: [], touch: [], fellAt: null, rose: false };
  let t = 0;
  let done = false;
  let mode = 'ground';
  let lastLanding: unknown = null;
  let airY = 0;
  let airDown = false;
  const step = (): void => {
    input.poll(DT);
    player.preStep(DT);
    phys.step(DT);
    player.postStep(DT);
    input.endStep();
    t += DT;
    const s = player.snapshot();
    if (s.mode === 'air' && mode === 'air') {
      if (s.pos[1] < airY - 1e-4) airDown = true;
      else if (airDown && s.pos[1] > airY + 1e-4) tr.rose = true;
    } else airDown = false;
    airY = s.pos[1];
    if (s.mode !== mode) {
      tr.modes.push(s.mode);
      if (mode === 'air') tr.touch.push([...s.pos]);
      if (s.mode === 'balance') tr.balanceOn.push({ x: s.pos[0], z: s.pos[2] });
    }
    mode = s.mode;
    tr.maxY = Math.max(tr.maxY, s.pos[1]);
    if (s.lastLanding && s.lastLanding !== lastLanding && JSON.stringify(s.lastLanding) !== JSON.stringify(lastLanding)) {
      lastLanding = s.lastLanding;
      tr.landings.push({ height: s.lastLanding.height, kind: s.lastLanding.kind });
    }
    if (s.pos[0] > TRENCH.x0 + 0.02 && s.pos[0] < TRENCH.x1 - 0.02 && s.pos[1] < -0.05) {
      if (!tr.fell) tr.fellAt = [...s.pos];
      tr.fell = true;
    }
  };
  for (let i = 0; i < 30; i++) step();
  t = 0;
  let scaleNow = scale;
  let acc = 0;
  let wall = 0;
  const facts = (): MissionFacts => ({ id: 'X', title: 'X', status: tr.fell ? 'failed' : done ? 'complete' : 'running', objective: { id: 'o', text: '', type: 'reach', region: null }, active: [], done: [], counts: { done: 0, total: 1 }, elapsed: t, detections: 0, timesCaught: 0, retries: 0, lastFail: null, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }) as MissionFacts;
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
  const r = await new Pilot(dbg, { timeScale: scale }, deps).run('X', { steps: [...steps, { kind: 'waitUntil', label: 'the end', test: () => (done = true) }] });
  return { r, tr, end: player.snapshot().pos };
}

/** Frame timings: time scale 4 with frames up to 100 and 40 ms, time scale 2 with frames up to 60 ms. */
const TIMINGS: Array<[number, number]> = [
  [4, 100],
  [4, 40],
  [2, 60],
];

describe('M01 solution on a loaded page, headless (P2-143, P2-066)', () => {
  it('beat 2: the double jump catches the 70 cm dais edge beside the ladder and pulls up onto it', async () => {
    const steps = retrySteps((s) => s.kind === 'jump' && s.double !== undefined);
    const a = DEN_ANCHORS['a_ladder']?.pos ?? [0, 0, 0];
    let seed = 0;
    for (let k = 0; k < 2; k++) {
      for (const [scale, frame] of TIMINGS) {
        const c = await drive(steps, [a[0], 0, a[2]], Math.PI, ++seed, scale, frame);
        const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} modes ${c.tr.modes.join('>')}`;
        expect(c.r.ok, where).toBe(true);
        expect(c.tr.modes, where).toContain('hang');
        expect(c.tr.modes, where).not.toContain('climb'); // not the ladder
        expect(c.end[1], where).toBeGreaterThan(SHRINE.h - 0.02);
      }
    }
  });

  it('beat 3: the walk off the dais lands in a roll', async () => {
    const steps = stepsBetween((s) => s.kind === 'goto' && s.target === 'a_chest_west', (s) => s.kind === 'goto' && Array.isArray(s.target) && s.target[1] === 1.285);
    const sh = DEN_ANCHORS['shrine']?.pos ?? [0, 0, 0];
    let seed = 10;
    for (const [scale, frame] of TIMINGS) {
      const c = await drive(steps, [sh[0], SHRINE.h, sh[2]], Math.PI / 2, ++seed, scale, frame);
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} landings ${JSON.stringify(c.tr.landings)}`;
      expect(c.r.ok, where).toBe(true);
      const drop = c.tr.landings.find((l) => l.height > 0.6);
      expect(drop?.kind, where).toBe('roll');
    }
  });

  it('beat 4: walks onto the wet pipe from its west end, balances along it and off its east end, whatever the frame timing', async () => {
    const steps = retrySteps((s) => s.kind === 'goto' && s.target === 'a_bridge_east');
    const bw = DEN_ANCHORS['a_bridge_west']?.pos ?? [0, 0, 0];
    let seed = 20;
    for (let k = 0; k < 2; k++) {
      for (const [scale, frame] of TIMINGS) {
        // From the stall cheese (the bot's way in) facing north, or from the checkpoint after a fall (the anchor, facing east).
        const stall = (seed + k) % 2 === 0;
        const c = await drive(steps, stall ? [-0.3, 0, 1.4] : [bw[0], 0, bw[2]], stall ? Math.PI : Math.PI / 2, ++seed, scale, frame);
        const where = `seed ${seed} scale ${scale} frames up to ${frame} ms from the ${stall ? 'stall' : 'checkpoint'}: ${c.r.reason ?? ''} modes ${c.tr.modes.join('>')}`;
        expect(c.r.ok, where).toBe(true);
        expect(c.tr.fell, where).toBe(false);
        expect(c.tr.modes, where).toContain('balance');
        expect(c.tr.modes, where).not.toContain('air'); // walked on and off, never hopped
        expect(c.tr.balanceOn[0]?.x ?? 9, where).toBeLessThan(TRENCH.x0);
        expect(Math.abs((c.tr.balanceOn[0]?.z ?? 0) - BRIDGE.z), where).toBeLessThan(0.07);
        expect(c.end[0], where).toBeGreaterThan(BRIDGE.x1);
      }
    }
  });

  it('beat 5: the LED string route: a hop onto the bench, along the string (a balance line) and off its end to the hatch', async () => {
    const steps = [...retrySteps((s) => s.kind === 'jump' && s.double === undefined && s.takeoff !== undefined && Array.isArray(s.toward) && s.toward[1] < -1.6)];
    const after = stepsBetween((s) => s.kind === 'goto' && Array.isArray(s.target) && s.target[1] < -1.7 && s.target[1] > -1.9 && s.tol === 0.04, (s) => s.kind === 'sneak' && !s.on);
    const from = [4.2 - 0.6, 0, -1.0] as Vec3Tuple;
    let seed = 40;
    for (const [scale, frame] of TIMINGS) {
      const c = await drive([{ kind: 'sneak', on: true }, ...steps, ...after], from, Math.PI / 2, ++seed, scale, frame);
      const where = `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} modes ${c.tr.modes.join('>')} end ${c.end.map((n) => n.toFixed(2))}`;
      expect(c.r.ok, where).toBe(true);
      expect(c.tr.maxY, where).toBeGreaterThan(BENCH_TOP);
      expect(c.tr.modes, where).toContain('balance');
      const on = c.tr.balanceOn.at(-1);
      expect(Math.hypot((on?.x ?? 0) - LED_STRING.from[0], (on?.z ?? 0) - LED_STRING.from[2]), where).toBeLessThan(0.12);
      const h = DEN_ANCHORS['hatch']?.pos ?? [0, 0, 0];
      expect(Math.hypot(c.end[0] - h[0], c.end[2] - h[2]), where).toBeLessThan(0.2);
    }
  });

  it('the old crossing is gone: a sprint jump with a double jump never clears the 2.2 m drain (criterion 3)', async () => {
    // A 1.05 m sprint run up along the middle room, the take-off at the bank's edge, the second press anywhere from early
    // to late in the first jump. Every try comes down in the drain, well short of the far bank.
    let seed = 60;
    let longest = 0;
    for (const [hold, dbl] of [[0.3, 0.12], [0.3, 0.25], [0.3, 0.32], [0.3, 0.4], [0.12, 0.2]] as const) {
      const steps: Step[] = [{ kind: 'jump', toward: [TRENCH.x1 + 1, -0.25], takeoff: [TRENCH.x0 - 0.03, -0.25], sprint: true, hold, double: dbl, doubleHold: 0.25 }];
      const c = await drive(steps, [-0.62, 0, -0.25], Math.PI / 2, ++seed, 2, 40);
      // The run ends as the rat sinks under the floor over the drain (the mission's fall): that is where it came down.
      const land = c.tr.fellAt;
      const where = `hold ${hold} double at ${dbl}: modes ${c.tr.modes.join('>')} max height ${c.tr.maxY.toFixed(2)}, under the floor at ${land?.map((n) => n.toFixed(2))}`;
      expect(c.tr.modes, where).toContain('air');
      // The double jump fired: over the full jump, or (P5-106) a rise after the fall (a press late on the way down peaks at 0.40 m).
      expect(c.tr.maxY > 0.52 || c.tr.rose, where).toBe(true);
      expect(land?.[0] ?? 9, where).toBeLessThan(TRENCH.x1 - 0.2);
      longest = Math.max(longest, (land?.[0] ?? 0) - TRENCH.x0);
    }
    expect(longest).toBeLessThan(TRENCH.x1 - TRENCH.x0 - 0.2);
  });
});
