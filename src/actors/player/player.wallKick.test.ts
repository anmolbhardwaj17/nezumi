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
const chimney = (w = 0.45, thick = 0.1): ColliderDesc[] => [
  FLOOR,
  boxFromBounds([-w / 2 - thick, 0, -0.3], [-w / 2, 1.2, 0.3], { tag: 'w0', surface: 'metal' }),
  boxFromBounds([w / 2, 0, -0.3], [w / 2 + thick, 1.2, 0.3], { tag: 'w1', surface: 'metal' }),
];

function rig(statics: ColliderDesc[], climbables: Climbable[] = []) {
  const phys = new PhysicsWorld();
  phys.addStatics(statics);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const modes: Array<{ to: string; reason: string; x: number; y: number; z: number; n: number }> = [];
  const noises: Array<{ kind: string; radius: number; surface?: string }> = [];
  const sfx: string[] = [];
  const hints: Array<{ id: string; text: string; n: number }> = [];
  let n = 0;
  const props = new PropWorld(phys, bus, new THREE.Group());
  const ctx: VerbContext = { bus, climbables, squeezeGaps: [], gnawables: [], interactables: [], props };
  const player = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
  bus.on('player:mode', (e) => modes.push({ to: e.to, reason: e.reason, x: player.snapshot().pos[0], y: player.snapshot().pos[1], z: player.snapshot().pos[2], n }));
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius, ...(e.surface ? { surface: e.surface } : {}) }));
  bus.on('sfx:play', (e) => sfx.push(e.id));
  bus.on('player:hint', (e) => hints.push({ ...e, n }));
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
  return { player, input, tick, modes, noises, sfx, hints, kickOnTouch, phys, step: () => n };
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

/**
 * P5-076 (decisions.md "2026-10-31 Wall kick without left and right keys"): in a chimney the chain is the jump button only.
 * The rat stands in the middle of the chimney facing along it (the walls to its left and right); no side input.
 */
describe('wall kick chain on the jump button only (P5-076)', () => {
  const kicksOf = (r: ReturnType<typeof rig>) => r.modes.filter((m) => m.reason === 'wall_kick');
  const trace = (r: ReturnType<typeof rig>): string => JSON.stringify(r.modes.map((m) => `${m.n} ${m.to}:${m.reason} x${m.x.toFixed(3)} y${m.y.toFixed(3)}`));
  /** Kicks alternate walls: the feet's x at each kick changes side. */
  const alternates = (ks: Array<{ x: number }>): boolean => ks.every((k, i) => i === 0 || Math.sign(k.x) !== Math.sign((ks[i - 1] as { x: number }).x));

  it('a chain of jump presses alternates walls with no side input, up a 0.45 m chimney', () => {
    const r = rig(chimney());
    let top = 0;
    // A full jump, then a press every 0.2 s (held 3 steps): the rhythm of someone tapping jump, nothing else.
    r.tick(260, () => {
      const k = r.step();
      top = Math.max(top, r.player.snapshot().pos[1]);
      if (k < 45) r.input.inject('jump', k >= 30 && k < 44);
      else r.input.inject('jump', (k - 45) % 12 < 3);
    });
    const ks = kicksOf(r);
    expect(ks.length, trace(r)).toBeGreaterThanOrEqual(3);
    expect(alternates(ks), trace(r)).toBe(true);
    for (let i = 1; i < ks.length; i++) expect((ks[i] as { y: number }).y).toBeGreaterThan((ks[i - 1] as { y: number }).y);
    expect(top, trace(r)).toBeGreaterThanOrEqual(1.2);
  });

  it('the first press in the air darts to the nearer wall and kicks off it toward the other', () => {
    const r = rig(chimney());
    r.player.place([0.07, 0, 0], 0);
    r.tick(10);
    let dart = false;
    r.tick(80, () => {
      const k = r.step();
      if (r.player.snapshot().chimney && !r.modes.some((m) => m.reason === 'wall_kick')) dart = true;
      r.input.inject('jump', (k >= 40 && k < 52) || (k >= 62 && k < 64));
    });
    const ks = kicksOf(r);
    expect(dart).toBe(true);
    expect(ks.length, trace(r)).toBeGreaterThanOrEqual(1);
    // The +x wall was the nearer: the kick is off it, flying toward -x.
    expect((ks[0] as { x: number }).x).toBeGreaterThan(0.15);
  });

  it('a press 0.25 s before the touch is kept and still kicks (0.55 m chimney)', () => {
    // Run 1: press on every touch, to learn when the second kick comes.
    const a = rig(chimney(0.55));
    a.player.place([0.18, 0, 0], 0);
    a.tick(10);
    a.input.inject('move', [-1, 0]);
    a.tick(140, () => {
      const k = a.step();
      if (!a.modes.some((m) => m.reason === 'jump')) {
        a.input.inject('jump', k >= 45);
        return;
      }
      if (a.modes.some((m) => m.reason === 'wall_kick')) a.input.inject('move', [0, 0]);
      else if (a.step() > 70) a.input.inject('move', [-1, 0]);
      a.kickOnTouch();
    });
    const ka = kicksOf(a);
    expect(ka.length, trace(a)).toBeGreaterThanOrEqual(2);
    const k1 = (ka[0] as { n: number }).n;
    const k2 = (ka[1] as { n: number }).n;
    const early = k2 - 15;
    expect(early).toBeGreaterThan(k1 + 1);
    // Run 2: the same take off and first kick, then one press 15 steps (0.25 s) before the second touch and none after.
    const b = rig(chimney(0.55));
    b.player.place([0.18, 0, 0], 0);
    b.tick(10);
    b.input.inject('move', [-1, 0]);
    let first = -1;
    b.tick(140, () => {
      const k = b.step();
      if (!b.modes.some((m) => m.reason === 'jump')) {
        b.input.inject('jump', k >= 45);
        return;
      }
      if (first < 0) {
        b.kickOnTouch();
        const kk = kicksOf(b)[0];
        if (kk) first = kk.n;
        return;
      }
      b.input.inject('move', [0, 0]);
      b.input.inject('jump', k >= early && k < early + 2);
    });
    const kb = kicksOf(b);
    expect(first, trace(b)).toBe(k1);
    expect(kb.length, trace(b)).toBeGreaterThanOrEqual(2);
    expect(Math.abs((kb[1] as { n: number }).n - k2), trace(b)).toBeLessThanOrEqual(1);
    expect(b.modes.some((m) => m.reason === 'double_jump' && m.n < (kb[1] as { n: number }).n)).toBe(false);
  });

  it('a side key held against the chain does not break it (0.55 m chimney: the flight outlasts the stick lock)', () => {
    for (const side of [-1, 1]) {
      const r = rig(chimney(0.55));
      r.player.place([0.1, 0, 0], 0);
      r.tick(10);
      let top = 0;
      // One side held from the start to the end (toward +x for -1, -x for +1), jump tapped.
      r.input.inject('move', [side, 0]);
      r.tick(300, () => {
        const k = r.step();
        top = Math.max(top, r.player.snapshot().pos[1]);
        // Up on the top: let go of everything.
        if (top >= 1.15) {
          r.input.inject('jump', false);
          r.input.inject('move', [0, 0]);
          return;
        }
        // A full jump, then a tap every 0.2 s (held 3 steps), as in the first test.
        if (k < 59) r.input.inject('jump', k >= 45);
        else r.input.inject('jump', (k - 59) % 12 < 3);
      });
      const ks = kicksOf(r);
      // Near the top a stick held into the wall ahead makes the press the double jump onto it (the low wall rule).
      expect(ks.length, `side ${side} ${trace(r)}`).toBeGreaterThanOrEqual(2);
      expect(alternates(ks), `side ${side} ${trace(r)}`).toBe(true);
      expect(top, `side ${side} ${trace(r)}`).toBeGreaterThanOrEqual(1.15);
    }
  });
});

/**
 * P5-078: a chimney flight ends when the feet clear the top of the wall ahead, and the rat lands on that top (never past the
 * far side of the wall); a player who only hops on the chimney floor gets a one-time hint.
 */
describe('chimney top and the kick hint (P5-078)', () => {
  const trace = (r: ReturnType<typeof rig>): string => JSON.stringify(r.modes.map((m) => `${m.n} ${m.to}:${m.reason} x${m.x.toFixed(3)} y${m.y.toFixed(3)}`));

  it('a late press at the top lands on the top of the wall ahead, not past it (thin 0.1 m and wide 0.4 m tops)', () => {
    for (const thick of [0.1, 0.4]) {
      // Tap rhythms from 10 to 18 steps: the faster ones press again at the top (a double jump flying across), the
      // slower ones let the last kick carry the feet over the top.
      for (const period of [10, 12, 14, 16, 18]) {
        const r = rig(chimney(0.45, thick));
        let far = 0;
        let pressed = 0;
        let onTop = false;
        r.tick(240, () => {
          const k = r.step();
          far = Math.max(far, Math.abs(r.player.snapshot().pos[0]));
          // Up on a top: let go for good (the run stops, the rat stays).
          const s = r.player.snapshot();
          if ((s.mode === 'ground' && s.pos[1] > 1.1) || r.modes.some((m) => m.reason.startsWith('land') && m.y > 1.1)) onTop = true;
          if (onTop) {
            r.input.inject('jump', false);
            return;
          }
          if (k < 45) r.input.inject('jump', k >= 30 && k < 44);
          else {
            const on = (k - 45) % period < 3;
            if (on && (k - 45) % period === 0) pressed++;
            r.input.inject('jump', on);
          }
        });
        const s = r.player.snapshot();
        const tag = `thick ${thick} period ${period} presses ${pressed} end x${s.pos[0].toFixed(3)} y${s.pos[1].toFixed(3)} ${trace(r)}`;
        expect(s.mode, tag).toBe('ground');
        expect(s.pos[1], tag).toBeGreaterThan(1.19);
        // On a wall's top: the centre between its inner face (0.225) and its outer face, never past the outer face.
        expect(Math.abs(s.pos[0]), tag).toBeGreaterThanOrEqual(0.225);
        expect(Math.abs(s.pos[0]), tag).toBeLessThanOrEqual(0.225 + thick);
        expect(far, tag).toBeLessThanOrEqual(0.225 + thick);
      }
    }
  });

  it('12 rapid jump presses through the climb end on the top, never past its far side (P5-082, thin and wide tops)', () => {
    // Someone mashing jump: a held first jump, then 11 taps (3 steps each) at random gaps of 4 to 19 steps (0.06 to 0.32 s),
    // pressed on through the landing on the top (nobody lets go there), then hands off.
    const fails: string[] = [];
    let onTops = 0;
    for (const thick of [0.1, 0.4]) {
      for (let seed = 1; seed <= 12; seed++) {
        let h = seed * 7919;
        const rnd = (): number => {
          h = (h * 1664525 + 1013904223) % 4294967296;
          return h / 4294967296;
        };
        const plan: Array<[number, number]> = [];
        let at = 30;
        plan.push([at, at + 7 + Math.floor(rnd() * 12)]);
        at = (plan[0] as [number, number])[1];
        for (let i = 0; i < 11; i++) {
          at += 4 + Math.floor(rnd() * 16);
          plan.push([at, at + 3]);
          at += 3;
        }
        const r = rig(chimney(0.45, thick));
        let far = 0;
        let top = 0;
        r.tick(at + 180, () => {
          const k = r.step();
          const p = r.player.snapshot().pos;
          far = Math.max(far, Math.abs(p[0]));
          top = Math.max(top, p[1]);
          r.input.inject('jump', plan.some(([a, b]) => k >= a && k < b));
        });
        const s = r.player.snapshot();
        const tag = `thick ${thick} seed ${seed} end ${s.mode} x${s.pos[0].toFixed(3)} y${s.pos[1].toFixed(3)} far ${far.toFixed(3)} top ${top.toFixed(3)} ${trace(r)}`;
        if (top < 1.15) continue; // the taps did not get this one up (too slow a rhythm): not the case under test
        onTops++;
        // On the top, in from its inner face (no perch on the lip) and the body (radius 3 cm) clear of its outer edge.
        const x = Math.abs(s.pos[0]);
        const ok = s.mode === 'ground' && s.pos[1] > 1.19 && x >= 0.225 + 0.015 && x <= 0.225 + thick - 0.03 && far <= 0.225 + thick;
        if (!ok) fails.push(tag);
      }
    }
    expect(fails, fails.join('\n')).toEqual([]);
    expect(onTops).toBeGreaterThanOrEqual(16);
  });

  it('standing hops on a chimney floor with no kick bring up the hint once', () => {
    const r = rig(chimney(0.45));
    // Straight up hops in the middle of the chimney (one press per hop, let go in the air): 12 s.
    r.tick(720, () => {
      const s = r.player.snapshot();
      r.input.inject('jump', s.mode === 'ground' && r.step() % 2 === 0);
    });
    expect(r.modes.filter((m) => m.reason === 'jump').length).toBeGreaterThanOrEqual(6);
    expect(r.modes.some((m) => m.reason === 'wall_kick')).toBe(false);
    expect(r.hints.length, JSON.stringify(r.hints)).toBe(1);
    expect(r.hints[0]?.id).toBe('wall_kick_chain');
    expect(r.hints[0]?.text).toBe('Press {jump} again while in the air');
    // About 3 s after the first jump (it was at step 30 or so).
    const first = r.modes.find((m) => m.reason === 'jump')?.n ?? 0;
    expect((r.hints[0]?.n ?? 0) - first).toBeGreaterThanOrEqual(180);
    expect((r.hints[0]?.n ?? 0) - first).toBeLessThanOrEqual(240);
  });

  it('no hint after a kick in the chimney, and none for hops away from a chimney', () => {
    const a = rig(chimney(0.45));
    a.input.inject('move', [-1, 0]);
    let kicked = false;
    a.tick(600, () => {
      const s = a.player.snapshot();
      if (!kicked && a.modes.some((m) => m.reason === 'wall_kick')) kicked = true;
      if (!a.modes.some((m) => m.reason === 'jump')) {
        if (s.mode === 'ground' && 0.225 - s.pos[0] <= 0.12) a.input.inject('jump', true);
        return;
      }
      a.input.inject('move', [0, 0]);
      if (!kicked) a.kickOnTouch();
      else a.input.inject('jump', s.mode === 'ground' && a.step() % 2 === 0 && s.pos[1] < 0.1);
    });
    expect(kicked, trace(a)).toBe(true);
    expect(a.hints).toEqual([]);
    const b = rig([FLOOR]);
    b.tick(600, () => b.input.inject('jump', b.player.snapshot().mode === 'ground' && b.step() % 2 === 0));
    expect(b.modes.filter((m) => m.reason === 'jump').length).toBeGreaterThanOrEqual(6);
    expect(b.hints).toEqual([]);
  });
});
