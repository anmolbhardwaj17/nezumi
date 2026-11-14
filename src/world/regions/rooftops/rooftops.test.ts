import * as fs from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { InputManager } from '../../../core/input';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { PlayerSystem } from '../../../actors/player/player';
import type { VerbContext } from '../../../actors/player/verbs';
import { LANDING, setMovePreset } from '../../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../../actors/player/movePresets';
import { CROW } from '../../../actors/crow/tuning';
import { isCrowSpawn } from '../../../actors/ai/spawn';
import { SAMPLE_HEIGHT, shadedAmbient, skyOpenness } from '../../../systems/light';
import { ROOFTOPS_DRAIN, ROOFTOPS_LEAVES, ROOFTOPS_PUDDLES, ROOFTOPS_TIN, ROOFTOPS_VOLUMES } from './index';
import { EAST_LIGHTS, WINDOW_SPOT } from './east';
import { sourceFromLight } from '../../../systems/lightSources';
import { WEATHER_PRESETS } from '../../../render/look';
import { VOLUME_MAX_REGION, VOLUME_STRENGTH_MAX } from '../../../render/volumes';
import { PropWorld } from '../../../systems/props';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { rooftops } from './index';
import { CATWALK, CROSS_BREAK, EAST_ANCHORS, EAST_ROUTES, PLANK, ROOFTOPS_ALL_ANCHORS } from './eastLayout';
import {
  CABLE,
  EAST_ANCHOR_IDS,
  GAP_BC,
  GAP_CD,
  MACHINE,
  ROOF_A,
  ROOF_B,
  ROOF_C,
  ROOF_D,
  ROOFTOPS_ANCHOR_IDS,
  ROUTES,
  STAND,
  STREET_Y,
  type RouteLeg,
} from './layout';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await rooftops.build({ quality: QUALITY_PRESETS.medium }, { time: 'day', weather: 'clear', era: 'present' });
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
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'rooftops')?.notes ?? '';
/** The crows' overhead cover test (regionRuntime `setupCrows`): a collider within 0.6 m over the feet. */
const covered = (p: Vec3Tuple): boolean => physics.raycastWorld({ x: p[0], y: p[1] + 0.03, z: p[2] }, { x: 0, y: 1, z: 0 }, CROW.sight.cover - 0.03, false) !== null;
/** Hidden from a crow overhead: the cover rule, or something straight over the rat blocking the crow's line (6 m up). */
const hidden = (p: Vec3Tuple): boolean => covered(p) || physics.raycastWorld({ x: p[0], y: p[1] + 0.12, z: p[2] }, { x: 0, y: 1, z: 0 }, 6, false) !== null;

describe('rooftops (P4-018): anchors and links', () => {
  it('defines every regions.json anchor (the main ones are the listed ones)', () => {
    const def = REGION_DEFS['rooftops'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...ROOFTOPS_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
    expect(built.reverb).toBe('rooftop');
  });

  it('every anchor stands on a floor at its height (the east block built: none of them is a stub on a bare slab)', () => {
    // Not on a floor by design: Karasu's perch (the dish's rim). M22's shiny things (P4-027) lie on floors: the ring on the
    // basket's laundry, the ball in roof C's box gutter, the cap on the tank lid.
    // P4-035: CH3_end's cut_sign_top is on the sign's top once it hangs tilted (the sign is upright here).
    const off = new Set(['karasu_perch', 'cut_sign_top']);
    for (const [name, a] of Object.entries(ROOFTOPS_ALL_ANCHORS)) {
      if (off.has(name)) continue;
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
    for (const id of EAST_ANCHOR_IDS) {
      const p = EAST_ANCHORS[id]?.pos as Vec3Tuple;
      expect(p, id).toBeDefined();
      expect(p[0], id).toBeGreaterThan(ROOF_D.x0);
      // Off the bare roof: on the catwalk, the sign, the sill.
      expect(p[1], id).toBeGreaterThan(0.5);
    }
  });

  it('links ladder_top to the back alley (its roof_ladder links back) and the antenna to the shrine (P4-022); the arcade roof walkway stays in regions.json', () => {
    expect(built.links).toEqual([{ to: 'back_alley', via: 'ladder_top' }, { to: 'inari_shrine', via: 'antenna' }]);
    expect(REGION_DEFS['back_alley']?.links.some((l) => l.to === 'rooftops' && l.via === 'roof_ladder')).toBe(true);
    expect(REGION_DEFS['rooftops']?.links.some((l) => l.to === 'shotengai' && l.via === 'ladder_top')).toBe(true);
    expect(REGION_DEFS['rooftops']?.links.some((l) => l.to === 'inari_shrine' && l.via === 'antenna')).toBe(true);
  });

  it('the second street gap (never jumpable) is crossed only by the board through the two parapet breaks', () => {
    expect(GAP_CD.x1 - GAP_CD.x0).toBeGreaterThan(2.1);
    for (const z of [2, 7, 12, 13.5]) {
      const g = ground((GAP_CD.x0 + GAP_CD.x1) / 2, z, 2);
      expect(g, `gap at z ${z}`).toBeCloseTo(STREET_Y, 2);
    }
    // The board: a walk (its top under the 2 cm step over the roofs on both sides), wood, the whole way over.
    for (let x = GAP_CD.x0 - 0.3; x <= GAP_CD.x1 + 0.3; x += 0.25) expect(ground(x, PLANK.z, 0.1), `board at ${x.toFixed(2)}`).toBeCloseTo(PLANK.top, 3);
    expect(PLANK.top).toBeLessThan(0.02);
    // The breaks: nothing stands in them at the board's line (both parapets either side are whole).
    for (const x of [GAP_CD.x0 - 0.1, GAP_CD.x1 + 0.1]) {
      expect(ground(x, PLANK.z, 1.5), `break at ${x}`).toBeLessThan(0.05);
      expect(ground(x, CROSS_BREAK.z0 - 0.3, 1.5), `parapet south of the break at ${x}`).toBeGreaterThan(0.8);
      expect(ground(x, CROSS_BREAK.z1 + 0.3, 1.5), `parapet north of the break at ${x}`).toBeGreaterThan(0.8);
    }
    // No balance line spans the second gap (the board is the way).
    expect((built.balanceLines ?? []).some((b) => b.points.some((p) => p[0] > GAP_CD.x0 - 0.1 && p[0] < GAP_CD.x1 + 0.1))).toBe(false);
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a single jump 0.45 m, a double jump 0.72 m, 0.86 m at most. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, double_jump: 0.72, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0, slide: 0 };
const LIFTS = new Set<RouteLeg['move']>(['pole', 'mantle', 'balance', 'launch']);

describe('rooftops routes (GAME.md "Traversal routes in every region")', () => {
  for (const r of [...Object.values(ROUTES), ...Object.values(EAST_ROUTES)]) {
    it(`route ${r.id} (${r.name}): ${r.from} to ${r.to}, each leg on the built floors, the reach rule holds`, () => {
      const legs = r.legs;
      const first = legs[0] as RouteLeg;
      const last = legs[legs.length - 1] as RouteLeg;
      const from = ROOFTOPS_ALL_ANCHORS[r.from]?.pos as Vec3Tuple;
      const to = ROOFTOPS_ALL_ANCHORS[r.to]?.pos as Vec3Tuple;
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
        if (l.move === 'launch') expect(rise, `${where}: the launcher's 1.1 m apex`).toBeLessThan(1.0);
        if (l.move === 'jump' || l.move === 'double_jump') expect(horiz(l.from, l.to), `${where}: jump gap`).toBeLessThanOrEqual(2.1);
        // Falls never hurt (above 2.5 m); the slide comes down 2 m but runs out (never a landing).
        if (l.move === 'drop' || l.move === 'slide') expect(-rise, where).toBeLessThan(2.5);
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
    });
  }

  it('A is the quiet one (cloth under the paws until the cable, two balance lines under cover), B the loud one (the gutter slide, the spoon)', () => {
    expect(ROUTES.A.kind).toBe('quiet');
    const nestAt = ROUTES.A.legs.findIndex((l) => l.to === (ROOFTOPS_ALL_ANCHORS['karasu_nest']?.pos as Vec3Tuple));
    expect(nestAt).toBeGreaterThan(0);
    const offFloor = ROUTES.A.legs.slice(1, nestAt).filter((l) => l.move === 'balance');
    expect(offFloor.map((l) => l.surface)).toEqual(['cloth', 'cloth']);
    expect(ROUTES.B.kind).toBe('loud');
    expect(ROUTES.B.legs.some((l) => l.move === 'slide' && l.surface === 'metal')).toBe(true);
    expect(ROUTES.B.legs.some((l) => l.move === 'launch' && l.surface === 'metal')).toBe(true);
    expect(ROUTES.B.legs.some((l) => l.move === 'pole')).toBe(true);
    expect(built.slides?.map((s) => s.id)).toEqual(['fallen_gutter']);
    expect(built.launchers?.map((l) => l.id)).toEqual(['tank_spoon']);
  });

  it("route A's laundry part is hidden from the crows (the canopy over the stair; the cover rule on the line and the pipe)", () => {
    for (const l of ROUTES.A.legs.filter((x) => x.covered)) {
      const strict = l.move === 'balance';
      for (let k = 0; k <= 10; k++) {
        const u = k / 10;
        const p: Vec3Tuple = [l.from[0] + (l.to[0] - l.from[0]) * u, l.from[1] + (l.to[1] - l.from[1]) * u, l.from[2] + (l.to[2] - l.from[2]) * u];
        expect(strict ? covered(p) : hidden(p), `${l.note} at ${p.map((n) => n.toFixed(2)).join(',')}`).toBe(true);
      }
    }
    // The pipe under the shed's kawara eave is covered too, from roof A's parapet to the machine room.
    for (let x = 9.1; x < 12.1; x += 0.25) expect(covered([x, 1.25, 11.0]), `pipe at ${x.toFixed(2)}`).toBe(true);
    // ...and the open roof where route B sprints is not (a crow can lock on there).
    for (const p of [[4.0, 0, 2.2], [6.5, 0, 3.4], [12.0, ROOF_B.y, 3.0]] as Vec3Tuple[]) expect(hidden(p), p.join(',')).toBe(false);
  });
});

describe('rooftops: cable bridges, falls, gusts, crows', () => {
  it('every cable bridge spans a street gap over 2.1 m (never jumpable), and the gap has no floor at roof height', () => {
    const cables = (built.balanceLines ?? []).filter((b) => b.id.startsWith('cable_bridge'));
    expect(cables.length).toBeGreaterThanOrEqual(1);
    for (const c of cables) {
      const xs = c.points.map((p) => p[0]);
      const span = Math.max(...xs) - Math.min(...xs);
      expect(span, c.id).toBeGreaterThan(2.1);
      // The street under the middle of the span is far below.
      const mid = c.points[Math.floor(c.points.length / 2)] as Vec3Tuple;
      expect(ground(mid[0], mid[2] + 0.2, mid[1]), `${c.id}: floor under its middle`).toBeCloseTo(STREET_Y, 2);
    }
    expect(GAP_BC.x1 - GAP_BC.x0).toBeGreaterThan(2.1);
    expect(CABLE.x1 - CABLE.x0).toBeGreaterThan(2.1);
  });

  it('a fall off any roof edge is over 6 m (knocked out): the streets lie under every roof by more than the knock out height', () => {
    for (const r of [ROOF_A, ROOF_B, ROOF_C, ROOF_D]) expect(r.y - STREET_Y, `${r.x0}`).toBeGreaterThan(LANDING.knockout);
    // Out through the ladder's gap in roof A's south parapet: the alley floor.
    expect(ground(2.0, -0.4, 0)).toBeCloseTo(STREET_Y, 2);
    // Off the cable bridge: the street.
    expect(ground(17.0, 10.3, 0.8)).toBeCloseTo(STREET_Y, 2);
  });

  it('a gust zone covers the cable bridge (its middle, at its height); its masking zone is the P4-005 one', () => {
    const zones = built.gusts ?? [];
    expect(zones.length).toBeGreaterThanOrEqual(1);
    const mid: Vec3Tuple = [(CABLE.x0 + CABLE.x1) / 2, MACHINE.top - 0.05, CABLE.z];
    expect(zones.some((z) => mid[0] >= z.min[0] && mid[0] <= z.max[0] && mid[1] >= z.min[1] && mid[1] <= z.max[1] && mid[2] >= z.min[2] && mid[2] <= z.max[2])).toBe(true);
  });

  it('two crows circle the open roofs (their circle and roost anchors exist), Karasu perches on his dish', () => {
    const crows = (built.actors ?? []).filter(isCrowSpawn);
    const flying = crows.filter((c) => c.circle);
    expect(flying.length).toBe(2);
    for (const c of flying) {
      expect(built.anchors[String(c.circle?.at)], c.id).toBeDefined();
      expect(built.anchors[String(c.roost)], c.id).toBeDefined();
    }
    const karasu = crows.find((c) => c.look === 'karasu');
    expect(karasu?.npc).toBeDefined();
    expect(built.anchors['karasu_perch']).toBeDefined();
  });
});

describe('rooftops: route B headless (the gutter slide, the spoon onto the stand)', () => {
  const rig = (anchor: string) => {
    const phys = new PhysicsWorld();
    phys.addStatics(built.colliders);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    const fires: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    bus.on('launcher:fire', (e) => fires.push(e.id));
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
    return { player, input, tick, modes, fires, dispose: () => phys.dispose() };
  };

  it('walking east off the AC unit rides the fallen gutter down onto roof B (a run out, never a landing)', () => {
    const r = rig('b_ac_top');
    try {
      r.input.inject('move', [0, 1]);
      r.tick(400, () => r.modes.includes('ground:slide_end') && r.player.snapshot().grounded);
      r.tick(30);
      const p = r.player.snapshot().pos;
      expect(r.modes, r.modes.join(' ')).toContain('slide:slide_on');
      expect(r.modes).toContain('ground:slide_end');
      expect(r.modes.some((m) => m.includes(':land'))).toBe(false);
      expect(p[1], p.join(',')).toBeCloseTo(ROOF_B.y, 2);
      expect(r.player.snapshot().knockedOut ?? false).toBe(false);
    } finally {
      r.dispose();
    }
  });

  it('a walking full jump into the spoon throws the rat onto the tank stand (stick on the stand)', () => {
    const r = rig('b_runup');
    try {
      const padZ = built.launchers?.[0]?.pad[2] ?? 0;
      let pressed = false;
      r.input.inject('move', [0, 1]);
      r.tick(300, () => {
        const p = r.player.snapshot().pos;
        if (!pressed && p[2] >= padZ - 0.62) {
          r.input.inject('jump', true);
          pressed = true;
        }
        const s = r.player.snapshot();
        return r.fires.length > 0 && s.mode === 'ground' && s.grounded && s.pos[1] > ROOF_B.y + 0.3;
      });
      r.input.inject('jump', false);
      r.tick(20);
      const p = r.player.snapshot().pos;
      expect(r.fires, r.modes.join(' ')).toEqual(['tank_spoon']);
      expect(p[1], `landed at ${p.join(',')} modes ${r.modes.join(' ')}`).toBeCloseTo(STAND.top, 2);
      expect(p[2]).toBeGreaterThan(STAND.z0);
    } finally {
      r.dispose();
    }
  });
});

describe('rooftops: built data', () => {
  it('every collider has a foley surface; roof C and roof D stand at roof A level', () => {
    const none = built.colliders.filter((c) => !c.surface).map((c) => c.tag ?? '?');
    expect(none, none.join(', ')).toEqual([]);
    expect(ROOF_C.y).toBe(ROOF_A.y);
    expect(ROOF_D.y).toBe(ROOF_A.y);
  });
});

describe('rooftops (P4-020): the look and sound pass data', () => {
  /** The sky share the gem sees at feet `p` through the region's colliders (as RegionRuntime.skyOpen does). */
  const sky = (p: Vec3Tuple): number => {
    const shade = built.skyShade;
    if (!shade) return 1;
    const through = shade.through ?? [];
    return skyOpenness([p[0], p[1] + SAMPLE_HEIGHT, p[2]], shade.reach, (from, d, dist) => {
      let o = { x: from[0], y: from[1], z: from[2] };
      let left = dist;
      for (let k = 0; k < 4 && left > 0; k++) {
        const hit = physics.raycastWorld(o, { x: d[0], y: d[1], z: d[2] }, left, false);
        if (!hit) return false;
        if (!hit.tag || !through.includes(hit.tag)) return true;
        const step = hit.toi + 0.02;
        o = { x: o.x + d[0] * step, y: o.y + d[1] * step, z: o.z + d[2] * step };
        left -= step;
      }
      return false;
    });
  };

  it('the gem sees the sky on the open roofs and little of it under the canopy, the outdoor units and the stands', () => {
    expect(built.skyShade).toBeDefined();
    const day = 0.81;
    for (const p of [[4.0, 0, 3.0], [12.2, ROOF_B.y, 3.0], [20.8, 0, 7.0], [31.0, 0, 3.6], [29.4, 2.6, 1.95]] as Vec3Tuple[]) {
      expect(shadedAmbient(day, sky(p), built.skyShade ?? { floor: 1, reach: 1 }), `open ${p.join(',')}`).toBeGreaterThan(0.5);
    }
    for (const p of [[4.85, 0, 11.4], [4.8, 0, 0.42], [8.6, 0, 4.0], [14.0, ROOF_B.y, 6.8], [28.75, 0, 5.8]] as Vec3Tuple[]) {
      expect(shadedAmbient(day, sky(p), built.skyShade ?? { floor: 1, reach: 1 }), `shade ${p.join(',')}`).toBeLessThan(0.3);
    }
  });

  it('carries its look and life: wind on the laundry, glare and moths only with the lamps, steam, clutter, foley spots on bare roof', () => {
    expect(built.reverb).toBe('rooftop');
    expect(built.aoScale).toBeGreaterThanOrEqual(1);
    expect(built.bakeLook).toBeDefined();
    expect(built.wind?.probe().items.filter((i) => i.kind === 'laundry').length).toBeGreaterThanOrEqual(15);
    expect((built.glare ?? []).length).toBeGreaterThanOrEqual(3);
    // Day: the lamps are off, so no moths (the build at dusk has them).
    expect(built.creatures).toBeUndefined();
    expect((built.steam ?? []).length).toBe(1);
    expect(built.clutter?.sim.items.length ?? 0).toBeGreaterThanOrEqual(30);
    // Every leaf lies on a roof's floor at its height.
    for (const [x, y, z] of ROOFTOPS_LEAVES) expect(ground(x, z, y), `leaf ${x},${z}`).toBeCloseTo(y, 2);
    // The foley spots lie on bare tar or coat (the surface under them is the roof's own concrete).
    const spots = built.foleySpots ?? [];
    expect(spots.length).toBe(2);
    expect(ground(ROOFTOPS_TIN.x, ROOFTOPS_TIN.z, 0)).toBeCloseTo(0, 2);
    expect(ground(ROOFTOPS_DRAIN.x, ROOFTOPS_DRAIN.z, ROOF_B.y)).toBeCloseTo(ROOF_B.y, 2);
    for (const f of spots) expect(physics.surfaceBelow(f.x, f.x === ROOFTOPS_DRAIN.x ? ROOF_B.y + 0.02 : 0.02, f.z), `${f.x},${f.z}`).toBe('concrete');
  });
});

describe('rooftops (P4-021): night fog and night heavy rain', () => {
  const night = async (weather: 'fog' | 'heavy_rain'): Promise<BuiltRegion> => rooftops.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather, era: 'present' });

  it('heavy rain: drips, puddles on the roofs, the city reflection env, no moths, no lightning; light shafts only in fog', async () => {
    const rain = await night('heavy_rain');
    const fog = await night('fog');
    try {
      expect(WEATHER_PRESETS.heavy_rain.lightning).toBe(false);
      const rv = rain.volumes ?? [];
      const fv = fog.volumes ?? [];
      expect(rv.length).toBe(0);
      expect(fv.length).toBe(10);
      expect(fv.length).toBeLessThanOrEqual(VOLUME_MAX_REGION);
      for (const v of fv) expect(v.strength, v.id).toBeLessThanOrEqual(VOLUME_STRENGTH_MAX);
      expect(ROOFTOPS_VOLUMES.neon.shape).toBe('box');
      expect((rain.drips ?? []).length).toBe(6);
      expect((fog.drips ?? []).map((d) => d.id)).toEqual(['rt_drip_tank_sweat']);
      expect(rain.env).toBe('city');
      expect(fog.env).toBeUndefined();
      expect(rain.creatures).toBeUndefined();
      expect(fog.creatures).toBeDefined();
      // One puddle set a floor in the rain (none in fog); every puddle lies on its roof's floor; each splashes (water foley).
      expect(rain.root.getObjectByName('rt_puddles')).toBeDefined();
      expect(rain.root.getObjectByName('rt_puddles_b')).toBeDefined();
      expect(fog.root.getObjectByName('rt_puddles')).toBeUndefined();
      for (const p of ROOFTOPS_PUDDLES.top) expect(ground(p.x, p.z, 0), `puddle ${p.x},${p.z}`).toBeCloseTo(0, 2);
      for (const p of ROOFTOPS_PUDDLES.b) expect(ground(p.x, p.z, ROOF_B.y), `puddle ${p.x},${p.z}`).toBeCloseTo(ROOF_B.y, 2);
      expect((rain.foleySpots ?? []).filter((f) => f.surface === 'water').length).toBe(ROOFTOPS_PUDDLES.top.length + ROOFTOPS_PUDDLES.b.length);
      // The night glare adds the maze bulb, Mori's window lamp and the neon's face.
      expect((rain.glare ?? []).map((g) => g.id)).toEqual(expect.arrayContaining(['rt_glare_maze', 'rt_glare_window', 'rt_glare_neon']));
    } finally {
      rain.dispose();
      fog.dispose();
    }
  });

  it("the gem's night lamps: the neon's light hangs over the catwalk's deck inside the rail; Mori's window lamp is a spot aimed at the slot", async () => {
    const rain = await night('heavy_rain');
    try {
      rain.root.updateMatrixWorld(true);
      const neon = rain.root.getObjectByName('rt_neon_light') as THREE.PointLight;
      const p = neon.getWorldPosition(new THREE.Vector3());
      expect(p.z).toBeGreaterThan(CATWALK.z0);
      expect(p.z).toBeLessThan(CATWALK.z1);
      expect(p.y - CATWALK.top).toBeGreaterThan(0.5);
      // P7-292: drawn paler and at half the strength, the gem still reads the old 16 cd; the cool fill over the bay is no gem
      // source and is not baked.
      expect(neon.intensity).toBeCloseTo(EAST_LIGHTS.neonDrawn.cd);
      expect(sourceFromLight(neon).intensity).toBeCloseTo(EAST_LIGHTS.neon.cd);
      const fill = rain.root.getObjectByName('rt_neon_fill') as THREE.PointLight;
      expect(fill.userData['noLight']).toBe(true);
      expect(fill.userData['bakeSkip']).toBe(true);
      const spots: THREE.SpotLight[] = [];
      rain.root.traverse((o) => {
        if ((o as THREE.SpotLight).isSpotLight) spots.push(o as THREE.SpotLight);
      });
      expect(spots.length).toBe(1);
      const t = (spots[0] as THREE.SpotLight).target.getWorldPosition(new THREE.Vector3());
      expect(t.distanceTo(new THREE.Vector3(...WINDOW_SPOT.target))).toBeLessThan(1e-4);
    } finally {
      rain.dispose();
    }
  });

  it('day and dusk draw no light shafts and no drips', () => {
    expect(built.volumes ?? []).toEqual([]);
    expect(built.drips ?? []).toEqual([]);
  });
});

