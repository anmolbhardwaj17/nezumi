import * as fs from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { InputManager } from '../../../core/input';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { forwardOf, PlayerSystem, rightOf } from '../../../actors/player/player';
import type { VerbContext } from '../../../actors/player/verbs';
import { setMovePreset } from '../../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../../actors/player/movePresets';
import { PropWorld } from '../../../systems/props';
import { stepRadius, landRadius, SURFACE_INFO } from '../../../systems/noise';
import { CatNav } from '../../nav/catNav';
import { LinkTrigger } from '../../../missions/runtime/triggers';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { inariShrine } from './index';
import {
  CHAIN,
  EMA,
  GAP_X,
  KENTO,
  PRIEST_LANE,
  ROUTES,
  SHRINE_ANCHOR_IDS,
  SHRINE_ANCHORS,
  SHRINE_SQUEEZE,
  TABLE,
  TOPS_2,
  TORII,
  TORII_N,
  TORII_S,
  toriiX,
  SECTION_1,
  SECTION_2,
  type RouteLeg,
} from './layout';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  await initNav();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await inariShrine.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'fog', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

/** The surface under (x, z) from just over `y`. */
const ground = (x: number, z: number, y: number): number | null => physics.groundHeight(x, z, y + 0.12);
const horiz = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'inari_shrine')?.notes ?? '';

describe('inari_shrine (P4-022): anchors and links', () => {
  it('defines every regions.json anchor (the listed ids are the main ones), the alley reverb', () => {
    const def = REGION_DEFS['inari_shrine'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...SHRINE_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
    expect(built.reverb).toBe('alley');
  });

  it('every anchor stands on a floor at its height', () => {
    for (const [name, a] of Object.entries(SHRINE_ANCHORS)) {
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
  });

  it('links roof_eaves to the rooftops (fired up the eave cable); the rooftops link back from the antenna; steps_bottom stays in regions.json', () => {
    expect(built.links).toEqual([{ to: 'rooftops', via: 'roof_eaves' }]);
    expect(built.linkAt).toEqual({ roof_eaves: 'eaves_cable_top' });
    expect(REGION_DEFS['rooftops']?.links.some((l) => l.to === 'inari_shrine' && l.via === 'antenna')).toBe(true);
    expect(REGION_DEFS['inari_shrine']?.links.some((l) => l.to === 'back_alley' && l.via === 'steps_bottom')).toBe(true);
  });

  it('walking up the eave cable fires the link (LinkTrigger at the cable, a rat standing on roof_eaves does not)', () => {
    const top = SHRINE_ANCHORS['eaves_cable_top']?.pos as Vec3Tuple;
    const eaves = SHRINE_ANCHORS['roof_eaves']?.pos as Vec3Tuple;
    const t = new LinkTrigger([{ to: 'rooftops', via: 'roof_eaves', pos: top }]);
    expect(t.update(eaves)).toBeNull();
    const cable = built.balanceLines?.find((l) => l.id === 'eaves_cable');
    expect(cable).toBeDefined();
    // From the bracket (point 1; point 0 is the level lead in on the tiles, P4-028) up to the cable's middle.
    const a = cable?.points[1] as Vec3Tuple;
    const b = cable?.points[2] as Vec3Tuple;
    expect(t.update([a[0], a[1] + 0.01, a[2]])).toBeNull();
    let fired = null;
    for (let i = 0; i <= 20 && !fired; i++) {
      const u = i / 20;
      fired = t.update([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + cable!.radius, a[2] + (b[2] - a[2]) * u]);
    }
    expect(fired?.to).toBe('rooftops');
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a single jump 0.45 m, a double jump 0.72 m, 0.86 m at most. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0 };
const LIFTS = new Set<RouteLeg['move']>(['pole', 'mantle', 'balance', 'climb']);

describe('inari_shrine routes (GAME.md "Traversal routes in every region")', () => {
  for (const r of Object.values(ROUTES)) {
    it(`route ${r.id} (${r.name}): ${r.from} to ${r.to}, each leg on the built floors, the reach rule holds`, () => {
      const legs = r.legs;
      const first = legs[0] as RouteLeg;
      const last = legs[legs.length - 1] as RouteLeg;
      const from = SHRINE_ANCHORS[r.from]?.pos as Vec3Tuple;
      const to = SHRINE_ANCHORS[r.to]?.pos as Vec3Tuple;
      expect(horiz(first.from, from)).toBeLessThan(0.05);
      expect(horiz(last.to, to)).toBeLessThan(0.05);
      expect(Math.abs(last.to[1] - to[1])).toBeLessThan(0.01);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i] as RouteLeg;
        const where = `${r.id} leg ${i} ${l.move} (${l.note})`;
        if (l.move !== 'pole' && l.move !== 'mantle') {
          const g0 = ground(l.from[0], l.from[2], l.from[1]);
          expect(g0, `${where}: from`).not.toBeNull();
          expect(Math.abs((g0 as number) - l.from[1]), `${where}: from ground ${g0}`).toBeLessThan(0.012);
        }
        if (l.move !== 'pole') {
          const g1 = ground(l.to[0], l.to[2], l.to[1]);
          expect(g1, `${where}: to`).not.toBeNull();
          expect(Math.abs((g1 as number) - l.to[1]), `${where}: to ground ${g1}`).toBeLessThan(0.012);
        }
        const rise = l.to[1] - l.from[1];
        if (!LIFTS.has(l.move)) {
          const max = RISE_MAX[l.move] ?? 0;
          expect(rise, `${where}: rise ${rise.toFixed(3)}`).toBeLessThanOrEqual(max + 1e-9);
          // Nothing over 0.86 m from a flat floor without a climb, a pole, a balance line or a launcher.
          expect(rise, where).toBeLessThanOrEqual(0.86);
        }
        if (l.move === 'jump') expect(horiz(l.from, l.to), `${where}: jump gap`).toBeLessThanOrEqual(2.1);
        // Falls never hurt (above 2.5 m).
        if (l.move === 'drop') expect(-rise, where).toBeLessThan(2.5);
        if (i > 0) {
          const p = legs[i - 1] as RouteLeg;
          expect(Math.abs(p.to[1] - l.from[1]), `${where}: height after leg ${i - 1}`).toBeLessThan(0.02);
          expect(horiz(p.to, l.from), `${where}: gap after leg ${i - 1}`).toBeLessThan(0.7);
        }
      }
      // At least two different moves besides walking.
      const moves = new Set(legs.map((l) => l.move).filter((m) => m !== 'walk' && m !== 'sneak' && m !== 'sprint'));
      expect(moves.size, `${r.id} moves ${[...moves].join(', ')}`).toBeGreaterThanOrEqual(2);
      // The regions.json note names the route, its anchors and its moves.
      const note = NOTE();
      expect(note).toContain(r.name);
      for (const a of [r.from, r.to, ...r.via]) expect(note, a).toContain(a);
      for (const m of moves) expect(note, m).toContain(m);
    });
  }

  it('A is the quiet one (no gravel step off the stairs: stone, wood, cloth), B the loud one (a gravel sprint, high lines in the open)', () => {
    expect(ROUTES.A.kind).toBe('quiet');
    expect(ROUTES.A.legs.some((l) => l.surface === 'gravel')).toBe(false);
    expect(ROUTES.A.legs.filter((l) => l.move === 'sneak' || l.move === 'walk').every((l) => SURFACE_INFO[l.surface].loud <= 1.0)).toBe(true);
    expect(ROUTES.A.legs.some((l) => l.move === 'climb')).toBe(true);
    expect(ROUTES.A.legs.some((l) => l.move === 'balance' && l.surface === 'wood')).toBe(true);
    expect(ROUTES.B.kind).toBe('loud');
    expect(ROUTES.B.legs.some((l) => l.move === 'sprint' && l.surface === 'gravel')).toBe(true);
    expect(ROUTES.B.legs.filter((l) => l.move === 'balance').length).toBe(2);
    // Every surface a leg names is what is under it (sampled at both ends).
    for (const r of Object.values(ROUTES)) {
      for (const l of r.legs) {
        if (l.move === 'pole' || l.move === 'mantle' || l.move === 'climb' || l.move === 'drop' || l.move === 'jump') continue;
        for (const p of l.move === 'sprint' ? [l.to] : l.move === 'balance' ? [l.from] : [l.from, l.to]) {
          const s = physics.surfaceBelow(p[0], p[1] + 0.03, p[2]);
          expect(s, `${r.id} ${l.note} at ${p.join(',')}`).toBe(l.surface);
        }
      }
    }
  });

  it('the moves are the built ones (P2 traversal and later): poles, climbable, balance lines exist with their colliders', () => {
    expect(built.poles?.map((p) => p.id).sort()).toEqual(['lantern_pole', 'rain_chain']);
    expect(built.climbables?.map((c) => c.id)).toEqual(['kento_face']);
    expect(built.balanceLines?.map((b) => b.id).sort()).toEqual(['eaves_cable', 'ema_rail', 'lantern_string', 'shimenawa']);
    // The kento's climbable face is its west face, from its stone foot to its cap.
    const k = built.climbables?.[0];
    expect(k?.base[0]).toBeCloseTo(KENTO.x0, 6);
    expect((k?.base[1] ?? 0) + (k?.height ?? 0)).toBeCloseTo(KENTO.top, 6);
    // The rail's line runs over the offering table's west end (the drop onto the cloth), the chain hangs over the basin.
    const rail = built.balanceLines?.find((b) => b.id === 'ema_rail');
    expect(rail?.points[1]?.[0]).toBeGreaterThan(TABLE.x0 + 0.1);
    expect(EMA.z).toBeGreaterThan(TABLE.z0);
    expect(CHAIN.x).toBeGreaterThan(TABLE.x1);
    // The crossbeam tops of the second section lie under the end of the first lantern jump.
    expect(ground(TOPS_2.x0 + 0.25, 4.35, 2.05)).toBeCloseTo(TORII.top, 3);
  });
});

describe('inari_shrine: the torii tunnel, gravel and stone', () => {
  it('the posts are 5 cm apart (no rat walks between them) but for the two 9 cm squeeze gaps either side of the out of line torii', () => {
    const gap = TORII.pitch - 2 * TORII.postR;
    expect(gap).toBeLessThan(0.06);
    const a = toriiX(2, SECTION_2.shifted - 1);
    const b = toriiX(2, SECTION_2.shifted);
    expect(b - a - 2 * TORII.postR).toBeCloseTo(0.09, 3);
    expect(SHRINE_SQUEEZE.map((g) => g.id)).toEqual(['torii_gap_s', 'torii_gap_n']);
    for (const g of SHRINE_SQUEEZE) {
      expect(g.a[0]).toBeCloseTo(GAP_X, 6);
      expect(g.width).toBeCloseTo(0.09, 6);
      // The mouths are each side of a wall of posts.
      const wall = g.id.endsWith('_s') ? TORII_S : TORII_N;
      expect(Math.sign(g.a[2] - wall)).toBe(-Math.sign(g.b[2] - wall));
    }
    // Between two ordinary posts the floor is blocked (a sphere the rat's size touches a post).
    const x = (toriiX(1, 5) + toriiX(1, 6)) / 2;
    for (const z of [TORII_S, TORII_N]) expect(physics.sphereTouchesWorld({ x, y: 0.1, z }, 0.03), `between posts at ${x.toFixed(3)}, ${z}`).toBe(true);
    expect(physics.sphereTouchesWorld({ x: GAP_X, y: 0.1, z: TORII_S }, 0.03)).toBe(false);
    expect(SECTION_1.n + SECTION_2.n).toBeGreaterThan(40);
  });

  it('gravel is the floor (x1.8, the loudest), the paving and the steps are stone (x0.8), the stoop tile, the sill and kasagi wood', () => {
    const at = (name: string): string | null => {
      const p = SHRINE_ANCHORS[name]?.pos as Vec3Tuple;
      return physics.surfaceBelow(p[0], p[1] + 0.03, p[2]);
    };
    expect(at('probe_gravel')).toBe('gravel');
    expect(at('probe_stone')).toBe('concrete');
    expect(at('probe_tile')).toBe('tile');
    expect(at('a_sill')).toBe('wood');
    expect(at('a_tops')).toBe('wood');
    expect(at('offering_table')).toBe('cloth');
    expect(at('roof_eaves')).toBe('tile');
    // Gravel 1.8x tile, stone 0.8x (walk steps and landings).
    expect(stepRadius('gravel', 'walk') / stepRadius('tile', 'walk')).toBeCloseTo(1.8, 6);
    expect(stepRadius('concrete', 'walk') / stepRadius('tile', 'walk')).toBeCloseTo(0.8, 6);
    expect(landRadius('gravel', 0.5) / landRadius('tile', 0.5)).toBeCloseTo(1.8, 6);
  });

  it('hide spots under the offering cloth, behind both fox plinths and in both gaps between torii posts', () => {
    const ids = (built.hideSpots ?? []).map((h) => h.id).sort();
    expect(ids).toEqual(['hide_fox_left', 'hide_fox_right', 'hide_offering_cloth', 'hide_torii_gap_n', 'hide_torii_gap_s']);
    // Under the cloth there is room (the table's top is 0.86 m up; nothing but its legs below).
    const t = (built.hideSpots ?? []).find((h) => h.id === 'hide_offering_cloth');
    expect(physics.sphereTouchesWorld({ x: t!.pos[0], y: 0.08, z: t!.pos[2] }, 0.05)).toBe(false);
  });

  it("Shiro's cat nav: inside and outside the tunnel meet only at its ends and the break, never through a wall of posts", () => {
    const blocked = (a: Vec3Tuple, b: Vec3Tuple): boolean => {
      const d = { x: b[0] - a[0], y: b[1] - a[1], z: b[2] - a[2] };
      const len = Math.hypot(d.x, d.y, d.z);
      if (len < 1e-6) return false;
      return physics.raycastWorld({ x: a[0], y: a[1], z: a[2] }, { x: d.x / len, y: d.y / len, z: d.z / len }, len, false) !== null;
    };
    const nav = new CatNav(built.catNav ?? { surfaces: [] }, blocked);
    // A path from the middle of section 1 inside to straight outside (south) goes round by the tunnel's ends or the break.
    const inside: Vec3Tuple = [9.0, 0, TORII.z];
    const outside: Vec3Tuple = [9.0, 0, 3.6];
    const p = nav.path(inside, outside);
    expect(p.found, JSON.stringify(p).slice(0, 300)).toBe(true);
    const xs = p.steps.map((s) => s.pos[0]);
    const viaEnd = xs.some((x) => x < toriiX(1, 0) - 0.05 || (x > toriiX(1, SECTION_1.n - 1) + 0.05 && x < toriiX(2, 0) - 0.05));
    expect(viaEnd, JSON.stringify(p.steps.map((s) => s.pos.map((n) => +n.toFixed(2))))).toBe(true);
    // No link crosses a wall of posts in the middle of a section.
    for (const l of nav.links) {
      for (const [a, b] of [[l.a0, l.b0], [l.a1, l.b1]] as Array<[Vec3Tuple, Vec3Tuple]>) {
        for (const wall of [TORII_S, TORII_N]) {
          const crosses = (a[2] - wall) * (b[2] - wall) < 0;
          const xm = (a[0] + b[0]) / 2;
          const inSection = (xm > toriiX(1, 0) && xm < toriiX(1, SECTION_1.n - 1)) || (xm > toriiX(2, 0) && xm < toriiX(2, SECTION_2.n - 1));
          if (crosses && inSection && a[1] < 1 && b[1] < 1) throw new Error(`cat link ${l.id} crosses the posts at x ${xm.toFixed(2)}`);
        }
      }
    }
    // The gaps are squeeze barriers; Shiro reaches his perches on the fox plinths.
    expect(nav.barriers.filter((b) => b.kind === 'squeeze').map((b) => b.id)).toEqual(['torii_gap_s', 'torii_gap_n']);
    const perch = SHRINE_ANCHORS['shiro_fox_left']?.pos as Vec3Tuple;
    expect(nav.path([5.3, 0, 4.0], perch).found).toBe(true);
  });
});

describe("inari_shrine: the priest's lanes (human navmesh)", () => {
  it('the priest walks the sando, through the tunnel, to the hall, the north strip, the courtyard, his post and the house', () => {
    const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).not.toBeNull();
    try {
      const legs: Array<[string, string]> = [['gate', 'tunnel_start'], ['tunnel_start', 'tunnel_end'], ['tunnel_end', 'hall_front'], ['gate', 'north_strip'], ['north_strip', 'courtyard'], ['courtyard', 'post'], ['post', 'house'], ['hall_front', 'courtyard']];
      const at = (n: string): Vec3Tuple => PRIEST_LANE.find(([k]) => k === n)?.[1] as Vec3Tuple;
      for (const [a, b] of legs) {
        const p = nav.findPath(at(a), at(b));
        expect(p, `${a} to ${b}`).not.toBeNull();
        const end = (p as Vec3Tuple[])[(p as Vec3Tuple[]).length - 1] as Vec3Tuple;
        expect(Math.hypot(end[0] - at(b)[0], end[2] - at(b)[2]), `${a} to ${b} ends at ${end.join(',')}`).toBeLessThan(0.3);
      }
      // Through the tunnel the path keeps between the walls of posts.
      const t = nav.findPath(at('tunnel_start'), at('tunnel_end')) as Vec3Tuple[];
      for (const q of t) expect(Math.abs(q[2] - TORII.z), q.join(',')).toBeLessThan(0.4);
    } finally {
      nav.dispose();
    }
  });
});

describe('inari_shrine: headless route pieces (the lantern climb, the drop onto the ema rail, the rain chain)', () => {
  const rig = (anchor: string) => {
    const phys = new PhysicsWorld();
    phys.addStatics(built.colliders);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    const props = new PropWorld(phys, bus, new THREE.Group());
    const ctx: VerbContext = { bus, climbables: built.climbables ?? [], poles: built.poles ?? [], balanceLines: built.balanceLines ?? [], slides: [], launchers: [], squeezeGaps: built.squeezeGaps ?? [], gnawables: [], interactables: [], props };
    const a = SHRINE_ANCHORS[anchor];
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
    /** Holds the stick that moves the rat along world (x, z) `w` for the camera as it is now (player.wet.test.ts). */
    const world = (w: [number, number]): void => {
      const rigYaw = player.rig as unknown as { moveRef: { locked: number | null }; yaw: number };
      if (rigYaw.moveRef.locked !== null) rigYaw.yaw = rigYaw.moveRef.locked;
      const f = forwardOf(rigYaw.yaw);
      const rt = rightOf(rigYaw.yaw);
      input.inject('move', [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]]);
    };
    tick(20);
    return { player, input, tick, world, modes, dispose: () => phys.dispose() };
  };

  it("walking into the wooden lantern's side from its foot climbs it onto its cap", () => {
    const r = rig('a_lantern_foot');
    try {
      r.tick(900, () => {
        // East into the face; on the climb the stick's up is up the face (latched at the grab).
        r.world([1, 0]);
        return r.player.snapshot().mode === 'ground' && r.player.snapshot().grounded && r.player.snapshot().pos[1] > KENTO.top - 0.03;
      });
      r.input.inject('move', [0, 0]);
      r.tick(20);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('climb:climb_start');
      expect(p[1], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeCloseTo(KENTO.top, 2);
    } finally {
      r.dispose();
    }
  });

  it("walking east off the crossbeam tops lands on the ema rack's rail (balance), and on along it", () => {
    const r = rig('a_tops');
    try {
      r.player.place([TOPS_2.x1 - 0.3, TORII.top, EMA.z], Math.PI / 2);
      r.tick(10);
      r.tick(400, () => {
        r.world([1, 0]);
        return r.player.snapshot().mode === 'balance' && r.player.snapshot().pos[0] > EMA.x0 + 0.6;
      });
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('balance:balance_on');
      expect(p[1], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeCloseTo(EMA.top, 1);
    } finally {
      r.dispose();
    }
  });

  it('walking into the rain chain from the basin climbs it and mantles onto the eaves', () => {
    const r = rig('a_basin');
    try {
      r.tick(1200, () => {
        r.world([1, 0]);
        return r.player.snapshot().mode === 'ground' && r.player.snapshot().grounded && r.player.snapshot().pos[1] > 2.9;
      });
      r.input.inject('move', [0, 0]);
      r.tick(20);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('climb:climb_start');
      expect(p[1], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeGreaterThan(2.95);
      expect(p[0]).toBeGreaterThan(CHAIN.x + 0.1);
    } finally {
      r.dispose();
    }
  });
});
