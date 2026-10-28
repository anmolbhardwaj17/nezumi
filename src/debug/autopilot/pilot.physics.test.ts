import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { PlayerSystem } from '../../actors/player/player';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET, MOVE_PRESET_NAMES, MOVE_PRESETS, type MovePresetName } from '../../actors/player/movePresets';
import type { MissionFacts } from '../../missions/runtime/mission';
import type { VerbContext } from '../../actors/player/verbs';
import { Pilot, type PilotDeps } from './runner';
import { stopDistance } from './nav';
import { goto, hold, interact, wait, waitUntil, wallKick } from './steps';
import type { Interactable } from '../../systems/interact';
import type { Vec3Tuple } from '../../core/events';
import type { AutopilotDebug, Step } from './types';

beforeAll(async () => {
  await initRapier();
});
afterAll(() => void setMovePreset(DEFAULT_MOVE_PRESET));

/**
 * P2-106: the real Pilot driving the real player (controller, input layer, Rapier) on each movement preset. Each control
 * tick waits whole 60 Hz frames of two sim steps (the bot's time scale 2, `load` 1), the mission clock is the sim time.
 */
const DT = 1 / 60;

/** `load` x the time scale is the sim steps per waited 60 Hz frame (load 3 at scale 4: a loaded page's 12 step frames). */
function rig(preset: MovePresetName, load = 1, botScale = 2, o: { yaw?: number; start?: Vec3Tuple; interactables?: Interactable[]; walls?: [Vec3Tuple, Vec3Tuple][]; pattern?: number[] } = {}) {
  setMovePreset(preset);
  let scale = 1;
  const phys = new PhysicsWorld();
  phys.addStatics([boxFromBounds([-6, -0.3, -6], [6, 0, 6], { tag: 'floor', surface: 'tile' }), ...(o.walls ?? []).map(([a, b]) => boxFromBounds(a, b, { tag: 'wall', surface: 'tile' }))]);
  phys.step(DT);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: o.interactables ?? [], props: null, hideSpots: [], killVolumes: [] };
  const player = new PlayerSystem(phys, input, o.start ?? [0, 0, 0], o.yaw ?? 0, 'haru', ctx);
  let t = 0;
  let top = 0;
  const step = (): void => {
    input.poll(DT);
    player.preStep(DT);
    phys.step(DT);
    player.postStep(DT);
    input.endStep();
    t += DT;
    top = Math.max(top, player.snapshot().pos[1]);
  };
  for (let i = 0; i < 30; i++) step();
  t = 0;
  top = 0;
  let done = false;
  let frameNo = 0;
  const facts = (): MissionFacts => ({ id: 'X', title: 'X', status: done ? 'complete' : 'running', objective: { id: 'o', text: '', type: 'reach', region: null }, active: [], done: [], counts: { done: 0, total: 1 }, elapsed: t, detections: 0, timesCaught: 0, retries: 0, lastFail: null, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }) as MissionFacts;
  const dbg: AutopilotDebug = {
    input: (a, v) => {
      if (a === 'move' || a === 'look') {
        const xy = Array.isArray(v) ? v : [0, 0];
        input.inject(a, [xy[0] ?? 0, xy[1] ?? 0]);
      } else input.inject(a, v === true || (typeof v === 'number' && v > 0));
    },
    state: () => {
      const s = player.snapshot();
      return { scene: 'test', mission: 'X', region: 'r', fps: 60, player: { pos: s.pos, yaw: s.yaw, hidden: false, detected: false, grounded: s.grounded, mode: s.mode, movePreset: preset, focus: s.focus, wallTouch: s.wallTouch ?? null } };
    },
    events: () => [],
    region: (cmd) => (cmd === 'cameraYaw' ? player.rig.moveBase : cmd === 'aiState' ? [] : null),
    mission: () => facts(),
    timeScale: (k) => void (scale = k),
    startMission: async () => undefined,
    // A render frame: `load` x the time scale steps (the bot's own time scale counts, as on the page).
    frames: async (n = 1) => {
      // P4-081: `pattern` gives each frame's steps in turn (0: a frame that ran no sim step), else `load` x the scale.
      if (o.pattern) {
        for (let f = 0; f < Math.max(1, n); f++) for (let k = 0; k < (o.pattern[frameNo++ % o.pattern.length] ?? 1); k++) step();
        return;
      }
      for (let f = 0; f < Math.max(1, n) * Math.max(1, Math.round(load * scale)); f++) step();
    },
  };
  const deps: PilotDeps = {
    wall: () => t * 500,
    sleep: async (ms) => {
      const frames = Math.max(1, Math.round((ms * 60) / 1000));
      for (let f = 0; f < frames * Math.max(1, Math.round(load * scale)); f++) step();
    },
  };
  const run = async (steps: Step[]) => {
    top = 0;
    const r = await new Pilot(dbg, { timeScale: botScale }, deps).run('X', { steps: [...steps, waitUntil('the end', () => (done = true))] });
    done = false;
    return r;
  };
  return { run, pos: () => player.snapshot().pos, top: () => top, t: () => t, scale: () => scale };
}

describe('autopilot goto plans its stop and its arcs with the active preset (P2-106)', () => {
  it('the stop distance follows each preset (Weighty walk about 0.1 m, sprint 0.3 to 0.5 m; Snappy short)', () => {
    const w = MOVE_PRESETS.weighty;
    expect(stopDistance(w, 1.1, false)).toBeGreaterThan(0.08);
    expect(stopDistance(w, 1.1, false)).toBeLessThan(0.16);
    expect(stopDistance(w, 2.6, false)).toBeGreaterThan(0.3);
    expect(stopDistance(w, 2.6, false)).toBeLessThan(0.5);
    expect(stopDistance(w, 0.45, true)).toBeLessThan(0.03);
    expect(stopDistance(MOVE_PRESETS.snappy, 1.1, false)).toBeLessThan(0.05);
  });

  for (const preset of MOVE_PRESET_NAMES) {
    it(`${preset}: walks and sprints to a point and comes to rest inside the tolerance, and reaches a point beside it without orbiting`, async () => {
      const r = rig(preset);
      const a = await r.run([goto([0, 1.5], { tol: 0.1 }), wait(1)]);
      expect(a.ok, a.reason).toBe(true);
      expect(Math.hypot(r.pos()[0], r.pos()[2] - 1.5)).toBeLessThan(0.1);
      const b = await r.run([goto([0, 4], { tol: 0.1, mode: 'sprint' }), wait(1)]);
      expect(b.ok, b.reason).toBe(true);
      expect(Math.hypot(r.pos()[0], r.pos()[2] - 4)).toBeLessThan(0.1);
      // A walk that turns hard onto a close point to the side: the rat would circle it at full stick.
      const t0 = r.t();
      const c = await r.run([goto([0, 2.5], { tol: 0.1, via: [[0.25, 3.2]] }), goto([-0.3, 2.6], { tol: 0.06 }), wait(1)]);
      expect(c.ok, c.reason).toBe(true);
      expect(Math.hypot(r.pos()[0] + 0.3, r.pos()[2] - 2.6)).toBeLessThan(0.06);
      expect(r.t() - t0).toBeLessThan(8);
    });

    it(`${preset}: a 0.06 s tap and a 0.30 s hold of jump on the mission clock give a 0.2 m hop and a 0.5 m jump`, async () => {
      const r = rig(preset);
      await r.run([wait(0.3), hold('jump', { seconds: 0.06 }), wait(1)]);
      const tap = r.top();
      await r.run([wait(0.3), hold('jump', { seconds: 0.3 }), wait(1)]);
      const full = r.top();
      expect(tap).toBeGreaterThanOrEqual(0.17);
      expect(tap).toBeLessThanOrEqual(0.23);
      expect(full).toBeGreaterThanOrEqual(0.46);
      expect(full).toBeLessThanOrEqual(0.54);
    });
  }

  for (const preset of MOVE_PRESET_NAMES) {
    it(`${preset}: a goto with tol 0.03 on a loaded page at time scale 4 (12 steps a frame) converges and is never reported stuck (P2-146)`, async () => {
      // Before P2-146 these circled 4 to 12 cm off (a walk moves 0.2 m in one such frame) and failed "stuck".
      const r = rig(preset, 3, 4);
      const cases: [number, number, 'walk' | 'sprint' | 'sneak'][] = [[0, 1.5, 'walk'], [0.4, 1.2, 'walk'], [0.4, 3.4, 'sprint'], [0.45, 3.5, 'walk'], [0.1, 3.1, 'sneak']];
      for (const [x, z, mode] of cases) {
        const a = await r.run([goto([x, z], { tol: 0.03, mode, timeout: 20 }), wait(0.5)]);
        expect(a.ok, `${x},${z} ${mode}: ${a.reason}`).toBe(true);
        expect(r.scale()).toBe(1);
        if (mode !== 'sprint') expect(Math.hypot(r.pos()[0] - x, r.pos()[2] - z)).toBeLessThan(0.04);
      }
    });
  }
});

describe('autopilot interact turns a rat that stands on its spot facing away (P2B-117)', () => {
  // M04's coin return: the cup 0.167 m in front of the goto spot, the machine's front behind it. On a loaded page the rat
  // overshot toward the machine and walked back onto the spot facing the arcade; the cup was behind it (no prompt) and the
  // creep back to a spot it already stood on did nothing.
  const cup: Interactable = { id: 'cup', kind: 'generic', pos: [0, 0.11, 0.167], radius: 0.2, prompt: 'Drop' };
  const machine: [Vec3Tuple, Vec3Tuple] = [[-0.4, 0, 0.2], [0.4, 1.5, 0.65]];
  for (const preset of MOVE_PRESET_NAMES) {
    it(`${preset}: no prompt facing away; an interact with \`at\` on the target creeps round to it and presses`, async () => {
      const away = rig(preset, 3, 4, { yaw: Math.PI, interactables: [cup], walls: [machine] });
      const a = await away.run([goto([0, 0], { tol: 0.06 }), interact({ focus: 'cup', timeout: 2 })]);
      expect(a.ok).toBe(false);
      expect(a.reason).toContain('focus cup');
      const r = rig(preset, 3, 4, { yaw: Math.PI, interactables: [cup], walls: [machine] });
      const b = await r.run([goto([0, 0], { tol: 0.06 }), interact({ focus: 'cup', at: [0, 0.167], timeout: 4 })]);
      expect(b.ok, b.reason).toBe(true);
      expect(r.pos()[1]).toBeLessThan(0.05);
    });
  }
});

describe('autopilot wall kicks up a chimney on a loaded page (P3-039)', () => {
  // M11's island B chimney (pachinko layout.ts): two walls 0.4 m apart, 1.6 m tall, open at the west end; the rat starts
  // 0.13 m inside the south wall's face and kicks up toward the north back. `load` 6 is a page drawing 10 frames a second
  // (6 steps a frame at time scale 1): the verifier's M11 failure under a second builder on the GPU.
  const walls: [Vec3Tuple, Vec3Tuple][] = [
    [[0, 0, -0.7], [3, 1.6, -0.2]],
    [[0, 0, 0.2], [3, 1.6, 0.7]],
  ];
  const kick = wallKick([0.35, 0.2], { press: 0.18, top: 1.6, drift: [0.2, 0], timeout: 8 });
  for (const load of [1, 3, 6, 9, 12]) {
    it(`load ${load}: up the chimney first try, onto a top`, async () => {
      const r = rig(DEFAULT_MOVE_PRESET, load, 4, { start: [0.35, 0, -0.07], walls });
      const a = await r.run([wait(0.3), kick]);
      const log = a.steps ?? [];
      expect(a.ok, `${a.reason} | ${log.slice(-4).join(' | ')}`).toBe(true);
      expect(r.pos()[1]).toBeGreaterThan(1.55);
      expect(log.some((l) => l.includes('up the chimney'))).toBe(true);
      // The pace fitted to the frames: an idle page keeps time scale 1, a loaded one runs about 2 steps a frame.
      const k = Number(/time scale ([\d.]+)/.exec(log.find((l) => l.includes('up the chimney')) ?? '')?.[1]);
      if (load === 1) expect(k).toBe(1);
      else expect(k).toBeLessThan(1);
    });
  }
  // P4-081: as in M20 and M11, the rat stands facing along the gap (east) and turns to the north back in its 9 cm run in.
  // Frames that run no sim step (a busy page, or the pace's scale under 1) and frames of two: the stick toward the wall until
  // the first touch and a press only after a step has seen the release climb on the first try with every pattern.
  const patterns: Record<string, number[]> = { half: [1, 0], halfB: [0, 1], third: [1, 0, 0], thirdB: [0, 1, 0], thirdC: [0, 0, 1], uneven: [1, 0, 2, 1, 0, 1, 2, 0, 1, 1], late: [1, 1, 2, 0, 1, 1, 1, 0, 2, 1, 1] };
  for (const [name, pattern] of Object.entries(patterns)) {
    it(`frames of ${name} steps (${pattern.join(',')}): up the chimney first try from a rat facing along the gap`, async () => {
      for (const dz of [-0.03, 0, 0.03]) {
        const r = rig(DEFAULT_MOVE_PRESET, 1, 4, { start: [0.35, 0, -0.07 + dz], yaw: Math.PI / 2, walls, pattern });
        const a = await r.run([wait(0.3), kick]);
        const log = a.steps ?? [];
        expect(a.ok, `dz ${dz}: ${a.reason} | ${log.slice(-3).join(' | ')}`).toBe(true);
        expect(r.pos()[1]).toBeGreaterThan(1.55);
      }
    });
  }
  it('with `from`, a rat off the start spot fails the step (a retry walks it back) and one on it climbs', async () => {
    const off = rig(DEFAULT_MOVE_PRESET, 6, 4, { start: [0.5, 0, -0.07], walls });
    const a = await off.run([wait(0.3), wallKick([0.35, 0.2], { from: [0.35, -0.07], press: 0.18, top: 1.6, drift: [0.2, 0] })]);
    expect(a.ok).toBe(false);
    expect(a.reason).toContain('not on the start spot');
    const on = rig(DEFAULT_MOVE_PRESET, 6, 4, { start: [0.35, 0, -0.07], walls });
    const b = await on.run([wait(0.3), wallKick([0.35, 0.2], { from: [0.35, -0.07], press: 0.18, top: 1.6, drift: [0.2, 0] })]);
    expect(b.ok, b.reason).toBe(true);
  });
});
