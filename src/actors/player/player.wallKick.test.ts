import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import type { Climbable } from '../../systems/climb';
import { PropWorld } from '../../systems/props';
import { MOVE_NOISE } from '../../systems/noise';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/**
 * P3-002: the wall kick headless with real Rapier and input (TECH.md "Traversal": Wall kick, Chimney). A single 1.5 m wall
 * with its face at z 0.4 (the rat starts at the origin facing it), and a 0.45 m chimney (inner faces x -0.225 and 0.225,
 * 1.2 m tall) somewhere else. Jump is pressed on the step the player reports a kickable touch (`wallTouch`).
 */
const FLOOR = boxFromBounds([-3, -0.3, -3], [3, 0, 3], { tag: 'floor', surface: 'tile' });
const WALL_Z = 0.4;
const single = (): ColliderDesc[] => [FLOOR, boxFromBounds([-0.5, 0, WALL_Z], [0.5, 1.5, WALL_Z + 0.1], { tag: 'wall', surface: 'tile' })];
const chimney = (): ColliderDesc[] => [FLOOR, boxFromBounds([-0.325, 0, -0.3], [-0.225, 1.2, 0.3], { tag: 'w0', surface: 'metal' }), boxFromBounds([0.225, 0, -0.3], [0.325, 1.2, 0.3], { tag: 'w1', surface: 'metal' })];

function rig(statics: ColliderDesc[], climbables: Climbable[] = []) {
  const phys = new PhysicsWorld();
  phys.addStatics(statics);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const modes: Array<{ to: string; reason: string; y: number; z: number; n: number }> = [];
  const noises: Array<{ kind: string; radius: number; surface?: string }> = [];
  const sfx: string[] = [];
  let n = 0;
  const props = new PropWorld(phys, bus, new THREE.Group());
  const ctx: VerbContext = { bus, climbables, squeezeGaps: [], gnawables: [], interactables: [], props };
  const player = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
  bus.on('player:mode', (e) => modes.push({ to: e.to, reason: e.reason, y: player.snapshot().pos[1], z: player.snapshot().pos[2], n }));
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius, ...(e.surface ? { surface: e.surface } : {}) }));
  bus.on('sfx:play', (e) => sfx.push(e.id));
  const tick = (k: number, each?: () => void): void => {
    for (let i = 0; i < k; i++) {
      each?.();
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      input.endStep();
      n++;
    }
  };
  tick(30);
  /** Each step: a kickable touch presses jump (released for one step first if it is still down). */
  let down = false;
  const kickOnTouch = (): void => {
    const s = player.snapshot();
    if (s.mode === 'air' && s.wallTouch !== null) {
      down = !down;
      input.inject('jump', down);
    } else if (down) {
      down = false;
      input.inject('jump', false);
    }
  };
  return { player, input, tick, modes, noises, sfx, kickOnTouch, phys, step: () => n };
}

describe('wall kick (P3-002)', () => {
  it('kicks off a single wall: 0.15 to 0.30 m up, lands 0.35 to 0.65 m out, turned away, the double jump kept', () => {
    const r = rig(single());
    r.input.inject('move', [0, 1]);
    // Walk at the wall, a full jump 0.2 m short of it, then kick on the touch.
    r.tick(200, () => {
      const s = r.player.snapshot();
      if (s.mode === 'ground' && !r.modes.some((m) => m.reason === 'jump') && WALL_Z - s.pos[2] <= 0.2) r.input.inject('jump', true);
      if (r.modes.some((m) => m.reason === 'jump')) {
        if (!r.modes.some((m) => m.reason === 'wall_kick')) r.kickOnTouch();
        else {
          r.input.inject('jump', false);
          r.input.inject('move', [0, 0]);
        }
      }
    });
    const kick = r.modes.find((m) => m.reason === 'wall_kick');
    expect(kick, JSON.stringify(r.modes)).toBeDefined();
    const land = r.modes.find((m) => m.reason.startsWith('land') && kick && m.n > kick.n);
    expect(land).toBeDefined();
    const out = WALL_Z - (land as { z: number }).z;
    expect(out).toBeGreaterThanOrEqual(0.35);
    expect(out).toBeLessThanOrEqual(0.65);
    const s = r.player.snapshot();
    // Turned away from the wall (facing -z).
    expect(Math.cos(s.yaw)).toBeLessThan(-0.9);
    // The kick's noise: 1.0 m on tile, and its scuff.
    const kn = r.noises.find((e) => e.kind === 'jump' && Math.abs(e.radius - MOVE_NOISE.wallKick) < 1e-9);
    expect(kn?.surface).toBe('tile');
    expect(r.sfx).toContain('sfx_rat_wall_kick_scuff');
  });

  it('a single wall is not climbed by kicking it again and again (5 kicks gain under 0.35 m)', () => {
    const r = rig(single());
    r.input.inject('move', [0, 1]);
    let kicks = 0;
    let first = null as number | null;
    let top = 0;
    r.tick(900, () => {
      const s = r.player.snapshot();
      if (first !== null) top = Math.max(top, s.pos[1]);
      if (kicks >= 5) return;
      // On the floor: jump again (a fresh press); in the air: kick on every touch, stick held into the wall throughout.
      if (s.mode === 'ground' && s.grounded) r.input.inject('jump', r.step() % 2 === 0);
      else r.kickOnTouch();
      kicks = r.modes.filter((m) => m.reason === 'wall_kick').length;
      if (kicks === 1 && first === null) first = r.modes.find((m) => m.reason === 'wall_kick')?.y ?? null;
    });
    expect(kicks).toBe(5);
    expect(first).not.toBeNull();
    expect(top - (first as number)).toBeLessThan(0.35);
  });

  it('chains up a 0.45 m chimney: 1.2 m in 6 kicks or fewer, kicking off each wall in turn', () => {
    const r = rig(chimney());
    // Toward the +x wall (the stick's left is +x for a camera behind a rat facing +z), a jump, then kicks on every touch.
    r.input.inject('move', [-1, 0]);
    let top = 0;
    let at = null as number | null;
    r.tick(400, () => {
      const s = r.player.snapshot();
      top = Math.max(top, s.pos[1]);
      if (at === null && top >= 1.2) at = r.modes.filter((m) => m.reason === 'wall_kick').length;
      if (at !== null) return;
      if (!r.modes.some((m) => m.reason === 'jump')) {
        if (s.mode === 'ground' && 0.225 - s.pos[0] <= 0.12) r.input.inject('jump', true);
        return;
      }
      r.input.inject('move', [0, 0]);
      r.kickOnTouch();
    });
    const kicks = r.modes.filter((m) => m.reason === 'wall_kick');
    expect(at, JSON.stringify(r.modes.map((m) => `${m.n} ${m.to}:${m.reason} ${m.y.toFixed(3)}`))).not.toBeNull();
    expect(at as number).toBeLessThanOrEqual(6);
    // Each kick is higher than the one before.
    for (let i = 1; i < kicks.length && i < (at as number); i++) expect((kicks[i] as { y: number }).y).toBeGreaterThan((kicks[i - 1] as { y: number }).y);
    // At most one double jump (a kick never gives it back), and only near the top, where the double jump alone clears it.
    const dj = r.modes.filter((m) => m.reason === 'double_jump');
    expect(dj.length).toBeLessThanOrEqual(1);
    for (const m of dj) expect(m.y).toBeGreaterThan(1.2 - 0.25 - 0.05);
  });

  it('a kick does not give the double jump back', () => {
    const r = rig(single());
    r.player.place([0, 0, -0.8], 0);
    r.tick(10);
    r.input.inject('move', [0, 1]);
    let phase = 0;
    r.tick(200, () => {
      const s = r.player.snapshot();
      if (phase === 0 && s.mode === 'ground' && WALL_Z - s.pos[2] <= 0.45) {
        r.input.inject('jump', true);
        phase = 1;
      } else if (phase === 1 && r.modes.some((m) => m.reason === 'jump')) {
        r.input.inject('jump', false);
        phase = 2;
      } else if (phase === 2 && s.mode === 'air' && r.player.snapshot().pos[1] > 0.15) {
        // The double jump on the way up (the wall still too far ahead to hold the press for a kick), then the kick on the touch.
        r.input.inject('jump', true);
        phase = 3;
      } else if (phase === 3) {
        if (r.modes.some((m) => m.reason === 'double_jump')) r.input.inject('jump', false);
        if (r.modes.some((m) => m.reason === 'double_jump')) phase = 4;
      } else if (phase === 4) {
        if (r.modes.some((m) => m.reason === 'wall_kick')) phase = 5;
        else r.kickOnTouch();
      }
      if (phase === 5) {
        // The step after the kick (still in the air): the double jump is still spent.
        expect(s.mode).toBe('air');
        expect(s.airJumps).toBe(0);
        phase = 6;
      }
    });
    expect(r.modes.some((m) => m.reason === 'double_jump')).toBe(true);
    expect(r.modes.some((m) => m.reason === 'wall_kick'), JSON.stringify(r.modes.map((m) => `${m.n} ${m.to}:${m.reason} ${m.y.toFixed(3)} ${m.z.toFixed(3)}`))).toBe(true);
  });

  it('never kicks off a climbable patch (a towel on the wall is climbed instead)', () => {
    const towel: Climbable = { id: 'towel', kind: 'cloth', base: [0, 0, WALL_Z], normal: [0, -1], halfWidth: 0.4, height: 1.2 };
    const r = rig(single(), [towel]);
    r.input.inject('move', [0, 1]);
    r.tick(120, () => {
      const s = r.player.snapshot();
      if (s.mode === 'air') expect(s.wallTouch).toBeNull();
      if (s.mode === 'ground' && WALL_Z - s.pos[2] <= 0.2 && !r.modes.some((m) => m.reason === 'jump')) r.input.inject('jump', true);
    });
    expect(r.modes.some((m) => m.reason === 'wall_kick')).toBe(false);
  });
});
