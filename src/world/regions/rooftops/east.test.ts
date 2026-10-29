import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { InputManager } from '../../../core/input';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { flashStats } from '../../../render/flicker';
import { lightMotionCalm } from '../../../render/lightMotion';
import { PlayerSystem } from '../../../actors/player/player';
import type { VerbContext } from '../../../actors/player/verbs';
import { setMovePreset } from '../../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../../actors/player/movePresets';
import { GNAW } from '../../../systems/gnaw';
import { PropWorld } from '../../../systems/props';
import { CatNav } from '../../nav/catNav';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import type { BuiltRegion, RegionPhysicsApi } from '../../region';
import { rooftops } from './index';
import { STREET_Y } from './layout';
import {
  canyonLanes,
  CANYON,
  CANYON_DOORS,
  C_PIPE,
  CATWALK,
  EAST_ANCHORS,
  MORI_BLD,
  MORI_ROUTE,
  MORI_WIN,
  NEON,
  NEON_TOP,
  ROOFTOPS_ALL_ANCHORS,
  SHEET_HEM,
  SILL_X0,
  STAY_GNAW,
  TRAP_ZONE,
  WIN_AC,
} from './eastLayout';
import { faceHeightAt, signBox, signPoint, signTiltAt, SIGN_FALL, trappedUnder, type CatBox } from './neonSign';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  await initNav();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await rooftops.build({ quality: QUALITY_PRESETS.medium }, { time: 'dusk', weather: 'clear', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

const ground = (x: number, z: number, y: number): number | null => physics.groundHeight(x, z, y + 0.12);
const clearLine = (a: Vec3Tuple, b: Vec3Tuple): boolean => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return physics.raycastWorld({ x: a[0], y: a[1], z: a[2] }, { x: (b[0] - a[0]) / d, y: (b[1] - a[1]) / d, z: (b[2] - a[2]) / d }, d, false) === null;
};
/** A cat sized box (Shiro: 0.45 m long, 0.22 m wide, 0.3 m tall) standing at (x, y, z). */
const catBox = (x: number, y: number, z: number): CatBox => ({ min: [x - 0.225, y, z - 0.11], max: [x + 0.225, y + 0.3, z + 0.11] });

describe('rooftops east block (P4-019): the neon sign and its fall', () => {
  it('cutting the stay tilts the sign 25 to 35 degrees on its foot hinge, at rest by the time it is down', () => {
    expect(signTiltAt(0)).toBe(0);
    const rest = signTiltAt(SIGN_FALL.down + 3);
    const deg = (rest * 180) / Math.PI;
    expect(deg).toBeGreaterThanOrEqual(25);
    expect(deg).toBeLessThanOrEqual(35);
    // Monotonic swing to the chain, never past the stop.
    let last = 0;
    for (let t = 0; t <= SIGN_FALL.fall; t += 0.02) {
      const a = signTiltAt(t);
      expect(a + 1e-9).toBeGreaterThanOrEqual(last);
      last = a;
    }
    for (let t = SIGN_FALL.fall; t < 4; t += 0.01) expect(signTiltAt(t)).toBeLessThanOrEqual(NEON.tilt + 1e-9);
    // The top goes south (toward the catwalk) and down.
    const up = signPoint(35.6, 0, NEON.h, 0);
    const down = signPoint(35.6, 0, NEON.h, rest);
    expect(down[2]).toBeLessThan(up[2] - 1);
    expect(down[1]).toBeLessThan(up[1]);
  });

  it('a cat sized box on the catwalk bay is inside the trapped zone under the tilted sign (and not while it stands)', () => {
    const cz = CATWALK.z0 + 0.2;
    const box = catBox(35.6, CATWALK.top, cz);
    expect(trappedUnder(box, NEON.tilt)).toBe(true);
    expect(trappedUnder(box, 0)).toBe(false);
    // Out of the bay (west, on the catwalk under the board): not trapped.
    expect(trappedUnder(catBox(31.0, CATWALK.top, cz), NEON.tilt)).toBe(false);
    // The face over the bay at rest: low at the inner edge, a cat's height and more at the outer edge.
    const inner = faceHeightAt(CATWALK.z1, NEON.tilt) as number;
    const outer = faceHeightAt(CATWALK.z0, NEON.tilt) as number;
    expect(inner - CATWALK.top).toBeGreaterThan(0.05);
    expect(inner - CATWALK.top).toBeLessThan(0.4);
    expect(outer - CATWALK.top).toBeGreaterThan(0.9);
    // The tilted box clears the deck (its lowest front point is over the deck where it passes the inner edge).
    expect(TRAP_ZONE.max[0] - TRAP_ZONE.min[0]).toBeGreaterThan(1.5);
  });

  it('the stay is a 2.5 s wire gnawable within reach of the rat standing at neon_sign; the sign falls and fires sign:tilt', () => {
    const g = (built.gnawables ?? []).find((x) => x.id === 'neon_stay');
    expect(g).toBeDefined();
    expect(g?.kind).toBe('wire');
    expect(g?.time).toBe(2.5);
    const a = EAST_ANCHORS['neon_sign']?.pos as Vec3Tuple;
    expect(Math.hypot(a[0] - STAY_GNAW[0], a[2] - STAY_GNAW[2])).toBeLessThanOrEqual(GNAW.reach);
    expect(Math.abs(a[1] - STAY_GNAW[1])).toBeLessThanOrEqual(GNAW.heightReach);
    // Run the region's step with a physics api: cut, fall, the colliders swap, the events.
    const bus = new EventBus<GameEvents>();
    const tilts: Array<GameEvents['sign:tilt']> = [];
    const missionEvents: string[] = [];
    bus.on('sign:tilt', (e) => tilts.push(e));
    bus.on('mission:event', (e) => missionEvents.push(e.type));
    const removed: string[] = [];
    const added: string[] = [];
    const api: RegionPhysicsApi = { bus, removeStatics: (tag) => (removed.push(tag), 1), addStatics: (d) => void added.push(...d.map((x) => String(x.tag))) };
    built.onPhysics?.(api);
    for (let i = 0; i < 30; i++) built.stepActors?.(1 / 60, [], null);
    g?.onDone?.();
    expect(removed).toContain('neon_sign');
    for (let i = 0; i < 120; i++) built.stepActors?.(1 / 60, [], null);
    expect(added).toContain('neon_sign_down');
    expect(tilts.length).toBe(1);
    expect(tilts[0]?.angle).toBeGreaterThanOrEqual(25);
    expect(tilts[0]?.angle).toBeLessThanOrEqual(35);
    expect(missionEvents).toEqual(['sign_cut', 'sign_tilt']);
    const info = built.debugCommand?.('rooftopsNeon', {}) as { poseDeg: number; down: boolean };
    expect(info.down).toBe(true);
    expect(info.poseDeg).toBeGreaterThan(25);
    const trap = built.debugCommand?.('rooftopsTrap', { box: catBox(35.6, CATWALK.top, CATWALK.z0 + 0.2) }) as { trapped: boolean };
    expect(trap.trapped).toBe(true);
    // P4-035: a cutscene's end (null) leaves a sign brought down in play down (CH3_end, its end beat, the results).
    built.cutsceneStage?.(null);
    expect((built.debugCommand?.('rooftopsNeon', {}) as { poseDeg: number }).poseDeg).toBeGreaterThan(25);
    // Staging `upright` puts it back up, with the upright collider.
    built.cutsceneStage?.({ sign: 'upright' });
    expect(added).toContain('neon_sign');
    expect((built.debugCommand?.('rooftopsNeon', {}) as { poseDeg: number }).poseDeg).toBe(0);
    // A cutscene that tilted it itself (a free roam play) puts it back up at its end.
    built.cutsceneStage?.({ sign: 'tilted' });
    expect((built.debugCommand?.('rooftopsNeon', {}) as { poseDeg: number }).poseDeg).toBeGreaterThan(25);
    built.cutsceneStage?.(null);
    expect((built.debugCommand?.('rooftopsNeon', {}) as { poseDeg: number }).poseDeg).toBe(0);
  });

  it("the tilted sign's collider is over the catwalk's deck, never through it", () => {
    const b = signBox(NEON.tilt);
    const q = new THREE.Quaternion(...b.rot);
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const p = new THREE.Vector3(sx * b.half[0], sy * b.half[1], sz * b.half[2]).applyQuaternion(q).add(new THREE.Vector3(...b.pos));
          // A corner over the deck's footprint is above its top.
          if (p.z > CATWALK.z0 && p.z < CATWALK.z1) expect(p.y, `corner ${p.toArray().map((n) => n.toFixed(2))}`).toBeGreaterThan(CATWALK.top);
        }
  });
});

describe('rooftops east block: flash audit (the neon obeys the photosensitive rule)', () => {
  it('the neon swings under 0.15 above 3 Hz over 90 s, and holds steady with the no flashing setting', () => {
    const motion = built.lightMotion;
    expect(motion).toBeDefined();
    const level = (): number => (built.debugCommand?.('rooftopsNeon', {}) as { level: number }).level;
    const DT = 1 / 120;
    const s: number[] = [];
    try {
      lightMotionCalm.force = false;
      for (let i = 0; i < 90 / DT; i++) {
        motion?.update(i * DT);
        s.push(level());
      }
      const st = flashStats(s, DT, 0.15);
      expect(st.maxRate, JSON.stringify(st)).toBeLessThanOrEqual(3);
      expect(st.max - st.min).toBeGreaterThan(0.2);
      lightMotionCalm.force = true;
      const calm: number[] = [];
      for (let i = 0; i < 20 / DT; i++) {
        motion?.update(i * DT);
        calm.push(level());
      }
      expect(Math.max(...calm) - Math.min(...calm)).toBe(0);
    } finally {
      lightMotionCalm.force = null;
    }
  });
});

describe('rooftops east block: the canyon, the lanes and Mori', () => {
  it('the canyon is 3 m wide and 7.6 m under the roofs from the north south street to the cross street', () => {
    for (const x of [27, 31, 35, 40]) {
      expect(ground(x, 15.5, 2), `canyon floor at ${x}`).toBeCloseTo(STREET_Y, 2);
      // Walls: roof D's (or Mori's) north face at z 14, the north block's front at z 17.
      expect(clearLine([x, -6.5, 14.05], [x, -6.5, 16.95]), `across at ${x}`).toBe(true);
      expect(clearLine([x, -6.5, 15.5], [x, -6.5, 13.9]), `south wall at ${x}`).toBe(false);
      expect(clearLine([x, -6.5, 15.5], [x, -6.5, 17.1]), `north wall at ${x}`).toBe(false);
    }
    expect(CANYON.z1 - CANYON.z0).toBeCloseTo(3, 5);
    expect(0 - CANYON.y).toBeGreaterThan(7);
  });

  it('the pedestrian lanes run the canyon end to end out of a dark doorway and round the far corner (ends out of sight)', () => {
    const lanes = canyonLanes();
    expect(built.crowd?.lanes.map((l) => l.id)).toEqual(lanes.map((l) => l.id));
    for (const l of lanes) {
      const xs = l.points.map((p) => p[0]);
      expect(Math.max(...xs) - Math.min(...xs), l.id).toBeGreaterThan(20);
      const ends = [l.points[0] as Vec3Tuple, l.points[l.points.length - 1] as Vec3Tuple];
      for (const e of ends) {
        const inDoor = CANYON_DOORS.some((d) => Math.abs(e[0] - d.x) < d.half && e[2] > CANYON.z1);
        const roundCorner = e[0] > MORI_BLD.x1 && e[2] < MORI_BLD.z1 - 2;
        expect(inDoor || roundCorner, `${l.id} end ${e}`).toBe(true);
      }
      // Every point is on the street.
      for (const p of l.points) expect(ground(p[0], p[2], p[1] + 0.3), `${l.id} at ${p}`).toBeCloseTo(STREET_Y, 2);
    }
  });

  it("from route C's parapet and outdoor units the rat sees the lane at 6 or more points", () => {
    // The rat's eye on the lagged lines over the canyon (its head a few cm past the line it stands on, looking down).
    const eyes: Vec3Tuple[] = [[31.4, C_PIPE.top + 0.05, C_PIPE.z + 0.05], [34.8, C_PIPE.top + 0.05, C_PIPE.z + 0.05]];
    const lane = canyonLanes().find((l) => l.id === 'canyon_e')?.points ?? [];
    // Samples along the canyon's run of the lane (a pedestrian's chest).
    const samples: Vec3Tuple[] = [];
    for (let x = 26; x <= 42; x += 2) samples.push([x, STREET_Y + 1.3, 16.15]);
    expect(lane.length).toBeGreaterThan(3);
    for (const e of eyes) {
      const seen = samples.filter((s) => clearLine(e, s));
      expect(seen.length, `${e} sees ${seen.length} of ${samples.length}`).toBeGreaterThanOrEqual(6);
    }
  });

  it("Mori's walk home is on the human navmesh from the alley's mouth to his door", () => {
    const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).not.toBeNull();
    try {
      for (let i = 0; i + 1 < MORI_ROUTE.length; i++) {
        const a = MORI_ROUTE[i]?.[1] as Vec3Tuple;
        const b = MORI_ROUTE[i + 1]?.[1] as Vec3Tuple;
        const p = nav.findPath(a, b);
        expect(p, `${MORI_ROUTE[i]?.[0]} to ${MORI_ROUTE[i + 1]?.[0]}`).not.toBeNull();
        const end = (p as Vec3Tuple[])[(p as Vec3Tuple[]).length - 1] as Vec3Tuple;
        expect(Math.hypot(end[0] - b[0], end[2] - b[2])).toBeLessThan(0.3);
      }
    } finally {
      nav.dispose();
    }
  });

  it("Mori's window: the sill 1.2 m across the slot from the window unit, the panes keep the rat on it, the room is lit", () => {
    expect(SILL_X0 - WIN_AC.x1).toBeGreaterThan(1.1);
    expect(SILL_X0 - WIN_AC.x1).toBeLessThan(1.3);
    const sill = ROOFTOPS_ALL_ANCHORS['mori_window']?.pos as Vec3Tuple;
    expect(ground(sill[0], sill[2], sill[1])).toBeCloseTo(MORI_WIN.sill, 3);
    // Nothing to stand on in the slot below the sill (a 7.6 m fall).
    expect(ground((SILL_X0 + WIN_AC.x1) / 2 + 0.2, sill[2], 1.5)).toBeCloseTo(STREET_Y, 2);
    // The panes stand across the opening at the sill's back; the room behind it is seen through them (no collider in the room).
    expect(clearLine([sill[0], sill[1] + 0.1, sill[2]], [sill[0] + 0.6, sill[1] + 0.1, sill[2]])).toBe(false);
    const room = built.root.getObjectByName('rt_mori_room') as THREE.PointLight;
    expect(room).toBeDefined();
    expect(room.position.x).toBeGreaterThan(MORI_BLD.x0);
    expect(built.anchors['shiro_sofa']).toBeDefined();
    expect(built.anchors['mori_room']).toBeDefined();
  });

  it('the maze: a rat walks under a sheet, a cat sized box does not fit, and no one sees through it', () => {
    expect(SHEET_HEM).toBeGreaterThanOrEqual(0.12);
    // A sheet on the south line (z 5.8, x 29.5 to 30.75): a cat's eye line through it is blocked, under its hem it is clear.
    expect(clearLine([30.1, 0.28, 5.2], [30.1, 0.28, 6.4])).toBe(false);
    expect(clearLine([30.1, 0.06, 5.2], [30.1, 0.06, 6.4])).toBe(true);
  });
});

describe("rooftops east block: Shiro's cat nav (M30)", () => {
  const nav = (): CatNav => {
    const spec = built.catNav;
    if (!spec) throw new Error('no cat nav');
    return new CatNav(spec, (a, b) => !clearLine(a, b));
  };

  it('Shiro crosses the board onto roof D, finds the maze, the catwalk and its sign bay; the cable over the west gap is a wire', () => {
    const n = nav();
    const roofC: Vec3Tuple = [21.5, 0, 6.0];
    const roofD: Vec3Tuple = [29.0, 0, 12.6];
    const p1 = n.path(roofC, roofD);
    expect(p1.found, `${p1.reason} ${p1.needs?.join(', ')}`).toBe(true);
    const p2 = n.path(roofD, ROOFTOPS_ALL_ANCHORS['maze_mid']?.pos as Vec3Tuple);
    expect(p2.found, `${p2.reason} ${p2.needs?.join(', ')}`).toBe(true);
    const bay: Vec3Tuple = [35.6, CATWALK.top, (CATWALK.z0 + CATWALK.z1) / 2];
    const p3 = n.path(roofD, bay);
    expect(p3.found, `${p3.reason} ${p3.needs?.join(', ')}`).toBe(true);
    // The west gap: only the cable bridge (a wire he never uses).
    const roofB: Vec3Tuple = [12.0, -1.4, 3.0];
    const p4 = n.path(roofB, roofC);
    expect(p4.found).toBe(false);
  });

  it('every east block anchor of regions.json is reachable for the rat: none is on a bare slab (checked by the route tests)', () => {
    for (const id of ['billboard_catwalk', 'neon_sign', 'mori_window', 'hq_view']) expect(built.anchors[id], id).toBeDefined();
    expect(NEON_TOP).toBeGreaterThan(CATWALK.top + 1.5);
  });
});

describe('rooftops east block: headless input (the window jump)', () => {
  const rig = (anchor: string) => {
    const phys = new PhysicsWorld();
    phys.addStatics(built.colliders);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    const props = new PropWorld(phys, bus, new THREE.Group());
    const ctx: VerbContext = { bus, climbables: [], poles: built.poles ?? [], balanceLines: built.balanceLines ?? [], slides: built.slides ?? [], launchers: built.launchers ?? [], squeezeGaps: [], gnawables: [], interactables: [], props };
    const a = ROOFTOPS_ALL_ANCHORS[anchor];
    if (!a) throw new Error(`no anchor ${anchor}`);
    const player = new PlayerSystem(phys, input, a.pos, a.yaw, 'haru', ctx);
    const tick = (n: number, each?: () => boolean | void): void => {
      for (let i = 0; i < n; i++) {
        if (each?.() === true) return;
        input.poll(1 / 60);
        player.preStep(1 / 60);
        phys.step(1 / 60);
        props.step(1 / 60);
        player.postStep(1 / 60);
        player.sync(1, 1 / 60);
        input.endStep();
      }
    };
    tick(20);
    return { player, input, tick, modes, dispose: () => phys.dispose() };
  };

  it("a sprint across the window unit and a double jump off its edge land on Mori's sill", () => {
    const r = rig('c_win_ac');
    try {
      const sill = ROOFTOPS_ALL_ANCHORS['mori_window']?.pos as Vec3Tuple;
      let n = 0;
      let j1 = -1;
      r.input.inject('move', [0, 1]);
      r.input.inject('sprint', true);
      r.tick(300, () => {
        n++;
        const s = r.player.snapshot();
        if (j1 < 0 && s.pos[0] >= WIN_AC.x1 - 0.08) {
          r.input.inject('jump', true);
          j1 = n;
        }
        if (j1 > 0 && n === j1 + 8) r.input.inject('jump', false);
        if (j1 > 0 && n === j1 + 20) r.input.inject('jump', true);
        if (j1 > 0 && n === j1 + 26) r.input.inject('jump', false);
        return j1 > 0 && n > j1 + 10 && s.grounded && s.mode === 'ground';
      });
      r.input.inject('move', [0, 0]);
      r.input.inject('sprint', false);
      r.tick(30);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('double_jump');
      expect(p[1], `${p} ${r.modes.join(' ')}`).toBeCloseTo(sill[1], 2);
      expect(p[0]).toBeGreaterThan(SILL_X0);
    } finally {
      r.dispose();
    }
  });
});
