import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { InputManager } from '../../../core/input';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { PlayerSystem } from '../../../actors/player/player';
import { MOVE } from '../../../actors/player/moveTuning';
import { selectHook, selectZip } from '../../../actors/player/threadLine';
import type { VerbContext } from '../../../actors/player/verbs';
import { PropWorld } from '../../../systems/props';
import type { SwingCord } from '../../../systems/swing';
import { contribution } from '../../../systems/light';
import { QUALITY_PRESETS } from '../../../render/quality';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import type { BuiltRegion, RegionVariant } from '../../region';
import { backAlley } from './index';
import {
  AC1,
  AC2,
  AC4,
  AC5,
  acZ,
  LAUNDRY,
  WEST_LANDING,
  AC_BRIDGE,
  BA,
  BACK_ALLEY_ANCHORS,
  BAIT_SPOTS,
  COURSE_HOOKS,
  HOOK_Y,
  LAUNDRY_ZIP,
  laundryZipPoints,
  PEST_LANES,
  PEST_VAN,
  PUP_NESTS,
  ROUTES,
  VAN_BEAM,
} from './layout';
import { beamDir, SWEEP_ID, vanYaw } from './pestVan';

/**
 * P3-029: the back alley's Chapter 2 additions. M18's Thread-Line course (route C: the hooks in AC5's line set and the second
 * laundry line as a zip line, from denki_vent and back) and M16 at dusk (the Kujo van and its headlight beam that the gem
 * reads, four pup nests, bait spots, the exterminators' lanes).
 */
beforeAll(async () => {
  await initRapier();
  await initNav();
});

const ctx = { quality: QUALITY_PRESETS.medium };
const NIGHT: RegionVariant = { time: 'night', weather: 'clear', era: 'present' };
/** P4-056: M18 runs in heavy rain (the flooded floor is the course's gate). */
const RAIN: RegionVariant = { time: 'night', weather: 'heavy_rain', era: 'present' };
const DUSK: RegionVariant = { time: 'dusk', weather: 'clear', era: 'present' };
const anchor = (n: string): Vec3Tuple => {
  const a = BACK_ALLEY_ANCHORS[n];
  if (!a) throw new Error(`no anchor ${n}`);
  return a.pos;
};
/** The paws' reach point the Thread-Line aims from (about the snout, 5 cm up: `pawsReach`). */
const paws = (feet: Vec3Tuple, yaw: number): Vec3Tuple => [feet[0] + Math.sin(yaw) * 0.08, feet[1] + 0.05, feet[2] + Math.cos(yaw) * 0.08];

describe('Thread-Line course (M18, route C)', () => {
  it('the hooks hang under the line set over the gap, each in reach and in front from its unit', () => {
    expect(HOOK_Y).toBeCloseTo(AC_BRIDGE.y - 0.057, 6);
    const hooks = COURSE_HOOKS.map((h) => ({ id: h.id, point: [AC_BRIDGE.x, HOOK_Y, h.z] as Vec3Tuple, facing: [0, 0] as [number, number] }));
    // From AC4's top facing north the south hook is the one aimed at; from AC5's top facing south the north one.
    const s = selectHook(hooks, paws(anchor('c_ac4_hook'), Math.PI), Math.PI, () => true);
    expect(s?.hook.id).toBe('hook_ac_s');
    expect(s && s.dist).toBeLessThan(MOVE.thread.range);
    const n = selectHook(hooks, paws(anchor('c_ac5_top'), 0), 0, () => true);
    expect(n?.hook.id).toBe('hook_ac_n');
    // Both hooks are over the open alley between the units' fronts.
    for (const h of COURSE_HOOKS) expect(Math.abs(h.z)).toBeLessThan(BA.zS - AC4.d);
  });

  it('the zip line drops at least 5 degrees, its high end is over AC5 and its low end over the arcade\'s back landing (P4-056)', () => {
    const pts = laundryZipPoints(32);
    const a = pts[0] as Vec3Tuple;
    const b = pts[pts.length - 1] as Vec3Tuple;
    const slope = Math.atan2(a[1] - b[1], Math.hypot(b[0] - a[0], b[2] - a[2]));
    expect(slope).toBeGreaterThan((5 * Math.PI) / 180);
    const line = { id: 'laundry_zip', points: pts, radius: LAUNDRY_ZIP.radius, surface: 'cloth' as const };
    const aim = selectZip([line], paws(anchor('c_zip_start'), BACK_ALLEY_ANCHORS['c_zip_start']?.yaw ?? 0), () => true);
    expect(aim?.line.id).toBe('laundry_zip');
    expect(anchor('c_zip_start')[0]).toBeGreaterThan(AC5.x0);
    expect(anchor('c_zip_start')[0]).toBeLessThan(AC5.x1);
    // The low end is over the dry landing by the arcade's back door: the ride carries Haru forward, not back to the vent.
    expect(b[0]).toBeLessThan(WEST_LANDING.x1);
    // The hanging rat (0.12 m line, 0.11 m paws to feet, the body a little lower) clears the first laundry line where it
    // crosses it, the AC stack and the landing until the drop.
    const hang = 0.12 + 0.11 + 0.05;
    for (const p of pts) {
      const u = (p[0] - LAUNDRY.from[0]) / (LAUNDRY.to[0] - LAUNDRY.from[0]);
      const lz = LAUNDRY.from[1] + (LAUNDRY.to[1] - LAUNDRY.from[1]) * u;
      if (u > 0 && u < 1 && Math.abs(p[2] - lz) < 0.15) expect(p[1] - hang, `over the laundry line at x ${p[0].toFixed(2)}`).toBeGreaterThan(AC2.y1 + 0.03);
      for (const ac of [AC1, AC2, AC4]) {
        const [z0, z1] = acZ(ac);
        if (p[0] > ac.x0 - 0.1 && p[0] < ac.x1 + 0.1 && p[2] > z0 - 0.1 && p[2] < z1 + 0.1) expect(p[1] - hang, `${ac.id}`).toBeGreaterThan(ac.y1);
      }
      if (p[0] < WEST_LANDING.x1) expect(p[1] - hang).toBeGreaterThan(WEST_LANDING.top);
    }
    expect(ROUTES.C.from).toBe('denki_vent');
    expect(ROUTES.C.to).toBe('arcade_back');
  });

  it('headless: from AC4 the hook swing (pumped, jump at the far peak) lands on AC5, the zip ends on the arcade\'s back landing', async () => {
    const built = await backAlley.build(ctx, RAIN);
    const phys = new PhysicsWorld();
    try {
      expect((built.hooks ?? []).map((h) => h.id)).toEqual(['hook_ac_s', 'hook_ac_n']);
      expect((built.zipLines ?? []).map((z) => [z.id, z.drawn])).toEqual([['laundry_zip', false]]);
      phys.addStatics(built.colliders);
      phys.step(1 / 60);
      const input = new InputManager();
      const bus = new EventBus<GameEvents>();
      const modes: string[] = [];
      bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
      const props = new PropWorld(phys, bus, new THREE.Group());
      const cords: SwingCord[] = [];
      const vctx: VerbContext = {
        bus,
        climbables: built.climbables ?? [],
        balanceLines: built.balanceLines ?? [],
        swingCords: cords,
        addSwingCord: (c) => {
          cords.push(c);
          return () => void cords.splice(cords.indexOf(c), 1);
        },
        hooks: built.hooks ?? [],
        zipLines: built.zipLines ?? [],
        squeezeGaps: [],
        gnawables: [],
        interactables: [],
        props,
      };
      const a = BACK_ALLEY_ANCHORS['c_ac4_hook'];
      if (!a) throw new Error('no c_ac4_hook');
      const player = new PlayerSystem(phys, input, a.pos, a.yaw, 'haru', vctx);
      player.setGadget('thread_line');
      let t = 0;
      const tick = (each?: () => void): void => {
        each?.();
        input.poll(1 / 60);
        player.preStep(1 / 60);
        phys.step(1 / 60);
        props.step(1 / 60);
        player.postStep(1 / 60);
        player.sync(1, 1 / 60);
        input.endStep();
        t += 1 / 60;
      };
      const stick = (wx: number, wz: number): [number, number] => {
        const c = player.rig.moveBase;
        return [wx * -Math.cos(c) + wz * Math.sin(c), wx * Math.sin(c) + wz * Math.cos(c)];
      };
      const snap = (): ReturnType<PlayerSystem['snapshot']> => player.snapshot();
      for (let i = 0; i < 40; i++) tick();
      input.inject('gadget', true);
      tick();
      input.inject('gadget', false);
      let grabT = -1;
      let lastW = 0;
      let released = false;
      for (let i = 0; i < 600 && !released; i++) {
        tick(() => {
          const sw = player.swingInfo();
          if (!sw) return;
          if (grabT < 0) grabT = t;
          const peak = lastW > 0 && sw.omega <= 0 && sw.theta > 0;
          if (t - grabT >= 2.0 && peak) {
            input.inject('move', [0, 0]);
            input.inject('jump', true);
            released = true;
            return;
          }
          const sg = Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega);
          input.inject('move', stick(Math.sin(sw.yaw) * sg, Math.cos(sw.yaw) * sg));
          lastW = sw.omega;
        });
      }
      expect(released).toBe(true);
      for (let i = 0; i < 10; i++) tick();
      input.inject('jump', false);
      for (let i = 0; i < 300 && !(snap().mode === 'ground' && snap().grounded); i++) tick();
      for (let i = 0; i < 30; i++) tick();
      const land = snap().pos;
      expect(land[1]).toBeCloseTo(AC5.y1, 2);
      expect(land[2]).toBeLessThan(BA.zN + AC5.d);
      // Under the zip line's high end, `gadget`, the slide, the drop onto the crates.
      const z = anchor('c_zip_start');
      for (let i = 0; i < 400; i++) {
        const p = snap().pos;
        const dx = z[0] - p[0];
        const dz = z[2] - p[2];
        const d = Math.hypot(dx, dz);
        if (d < 0.04) break;
        input.inject('sneak', d < 0.2);
        input.inject('move', stick(dx / d, dz / d));
        tick();
      }
      input.inject('move', [0, 0]);
      input.inject('sneak', false);
      for (let i = 0; i < 20; i++) tick();
      input.inject('gadget', true);
      tick();
      input.inject('gadget', false);
      for (let i = 0; i < 400; i++) {
        tick();
        if (i > 30 && snap().mode === 'ground' && snap().grounded) break;
      }
      for (let i = 0; i < 40; i++) tick();
      const end = snap().pos;
      expect(end[1]).toBeCloseTo(WEST_LANDING.top, 2);
      expect(end[0]).toBeLessThan(WEST_LANDING.x1);
      for (const m of ['swing:hook_grab', 'air:swing_jump', 'zip:zip_grab', 'air:zip_end']) expect(modes, modes.join(' ')).toContain(m);
    } finally {
      phys.dispose();
      built.dispose();
    }
  }, 30000);

  /**
   * P4-056 swing assist: a novice on AC4 throws the line, holds the stick toward the far unit the whole time (no pumping
   * rhythm) and presses jump once at some moment of the swing; the assist pumps with the swing and holds the jump until it can
   * throw across: every press time lands on AC5's top.
   */
  it('headless: a novice input (stick held toward AC5, one jump press at any moment) still crosses onto AC5', async () => {
    const built = await backAlley.build(ctx, RAIN);
    const phys = new PhysicsWorld();
    try {
      phys.addStatics(built.colliders);
      phys.step(1 / 60);
      const out: string[] = [];
      for (const press of [0.2, 0.7, 1.15, 1.6, 2.4]) {
        const input = new InputManager();
        const bus = new EventBus<GameEvents>();
        const props = new PropWorld(phys, bus, new THREE.Group());
        let focus: string | null = null;
        bus.on('interact:focus', (e) => void (focus = e.id));
        const cords: SwingCord[] = [];
        const vctx: VerbContext = {
          bus,
          climbables: built.climbables ?? [],
          balanceLines: built.balanceLines ?? [],
          swingCords: cords,
          addSwingCord: (c) => {
            cords.push(c);
            return () => void cords.splice(cords.indexOf(c), 1);
          },
          hooks: built.hooks ?? [],
          zipLines: built.zipLines ?? [],
          squeezeGaps: [],
          gnawables: [],
          interactables: [],
          props,
        };
        const a = BACK_ALLEY_ANCHORS['c_ac4_hook'];
        if (!a) throw new Error('no c_ac4_hook');
        const player = new PlayerSystem(phys, input, a.pos, a.yaw, 'haru', vctx);
        player.setGadget('thread_line');
        let t = 0;
        const tick = (): void => {
          input.poll(1 / 60);
          player.preStep(1 / 60);
          phys.step(1 / 60);
          props.step(1 / 60);
          player.postStep(1 / 60);
          player.sync(1, 1 / 60);
          input.endStep();
          t += 1 / 60;
        };
        const stick = (wx: number, wz: number): [number, number] => {
          const c = player.rig.moveBase;
          return [wx * -Math.cos(c) + wz * Math.sin(c), wx * Math.sin(c) + wz * Math.cos(c)];
        };
        for (let i = 0; i < 40; i++) tick();
        input.inject('gadget', true);
        tick();
        input.inject('gadget', false);
        let grabT = -1;
        let cue = false;
        let pressedAt: { theta: number; omega: number } | null = null;
        // North (toward AC5) held the whole time; one press of jump, 0.15 s long.
        for (let i = 0; i < 600; i++) {
          input.inject('move', stick(0, -1));
          const sw = player.swingInfo();
          if (sw && grabT < 0) grabT = t;
          if (grabT >= 0 && t - grabT >= press && t - grabT < press + 0.15) {
            if (!pressedAt && sw) pressedAt = { theta: sw.theta, omega: sw.omega };
            input.inject('jump', true);
          } else input.inject('jump', false);
          tick();
          const f = player.snapshot();
          if (f.mode === 'swing' && focus === 'swing_release') cue = true;
          if (grabT >= 0 && t - grabT > press + 0.2 && f.mode === 'ground' && f.grounded) break;
        }
        input.inject('move', [0, 0]);
        for (let i = 0; i < 30; i++) tick();
        const land = player.snapshot().pos;
        out.push(`press ${press.toFixed(2)} s (theta ${pressedAt?.theta.toFixed(0)}, omega ${pressedAt?.omega.toFixed(2)}): landed ${land.map((n) => n.toFixed(2)).join(', ')}${cue ? ', cue seen' : ''}`);
        expect(land[1], out.join(' | ')).toBeCloseTo(AC5.y1, 2);
        expect(land[2], out.join(' | ')).toBeLessThan(BA.zN + AC5.d);
        expect(cue, out.join(' | ')).toBe(true);
        player.dispose?.();
      }
    } finally {
      phys.dispose();
      built.dispose();
    }
  }, 60000);
});

describe('M16 at dusk: the Kujo van, the pup nests, bait spots and lanes', () => {
  it('the beam sweeps from the alley south half to the north wall and back, and stealth sees it only while it shines', () => {
    expect(vanYaw(0)).toBeCloseTo(PEST_VAN.yaw, 9);
    expect(vanYaw(1)).toBeCloseTo(PEST_VAN.yaw, 9);
    expect(vanYaw(0.5)).toBeCloseTo(PEST_VAN.yaw - PEST_VAN.turn, 9);
    // Where the beam's axis is 10 m in from the lamp: in the south half at rest, past the north wall at the middle of the pass.
    const zAt = (yaw: number, d: number): number => {
      const dir = beamDir(yaw);
      const k = d / -dir[0];
      return VAN_BEAM.at[2] + dir[2] * k;
    };
    expect(zAt(vanYaw(0), 10)).toBeGreaterThan(0);
    expect(zAt(vanYaw(0), 10)).toBeLessThan(BA.zS);
    expect(zAt(vanYaw(0.5), 10)).toBeLessThan(BA.zN);
    // The beam's origin is inside the end barrier (x 25.6), so its shadow rays start in the alley.
    expect(VAN_BEAM.at[0]).toBeLessThan(BA.x1 + 0.6);
  });

  it('dusk builds the van, its sweep and stealth beam, the nests and laid bait boxes; night has none of them', async () => {
    const dusk = await backAlley.build(ctx, DUSK);
    const night = await backAlley.build(ctx, NIGHT);
    try {
      expect(dusk.root.getObjectByName('kujo_van')).toBeDefined();
      expect(night.root.getObjectByName('kujo_van')).toBeUndefined();
      expect(dusk.stealthLights?.length).toBe(1);
      expect(night.stealthLights ?? []).toEqual([]);
      expect(dusk.ambientScale).toBeLessThan(1);
      expect(night.ambientScale).toBeUndefined();
      const laid = BAIT_SPOTS.filter((b) => b.laid).length;
      expect(dusk.colliders.filter((c) => c.tag === 'bait_box').length).toBe(laid);
      expect(night.colliders.filter((c) => c.tag === 'bait_box').length).toBe(0);
      for (const n of PUP_NESTS) expect(dusk.anchors[n.id], n.id).toBeDefined();
      // The stealth beam: dark before the pass, lighting a rat 6 m in at its middle.
      const beam = dusk.stealthLights?.[0];
      if (!beam) throw new Error('no beam');
      const station: Vec3Tuple = [19.0, 0.05, -0.45];
      dusk.update?.(0.01, 1 / 60, { lighting: { practicals: 1 } } as never);
      expect(beam.intensity).toBe(0);
      const set = dusk.lightMotion;
      if (!set) throw new Error('no light motion');
      set.trigger(SWEEP_ID, 1);
      dusk.update?.(1 + VAN_BEAM.every.dur * 0.45, 1 / 60, { lighting: { practicals: 1 } } as never);
      expect(beam.intensity).toBeGreaterThan(VAN_BEAM.cd * 0.8);
      expect(contribution(beam, station)).toBeGreaterThan(8);
    } finally {
      dusk.dispose();
      night.dispose();
    }
  });

  it('the exterminators lanes are walkable on the human navmesh and every bait spot is on its floor', async () => {
    const built: BuiltRegion = await backAlley.build(ctx, DUSK);
    let nav: HumanNav | null = null;
    try {
      nav = buildHumanNav(navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY }) as NavInput);
      if (!nav) throw new Error('no navmesh');
      for (const [lane, pts] of Object.entries(PEST_LANES)) {
        for (let i = 1; i < pts.length; i++) {
          const a = anchor(pts[i - 1] as string);
          const b = anchor(pts[i] as string);
          const path = nav.findPath(a, b);
          expect(path, `${lane}: ${pts[i - 1]} to ${pts[i]}`).not.toBeNull();
          const end = (path as Vec3Tuple[])[(path as Vec3Tuple[]).length - 1] as Vec3Tuple;
          expect(Math.hypot(end[0] - b[0], end[2] - b[2]), `${lane}: reaches ${pts[i]}`).toBeLessThan(0.25);
        }
      }
      for (const b of BAIT_SPOTS) {
        const c = nav.closestPoint(b.at);
        expect(c && Math.hypot(c[0] - b.at[0], c[2] - b.at[2]), b.id).toBeLessThan(0.2);
      }
    } finally {
      nav?.dispose();
      built.dispose();
    }
  });
});
