import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { CONNECTORS } from '../../connectors/defs';
import { ConnectorKit, bendPath, drainGrateExit, gutterRun, openDistance, pathCapsules, solidGround, sweepTube, wallGap, type OpenSpace } from '../../prefabs/connectors/kit';
import type { V3 } from '../../prefabs/parts';
import { connDenKitchen } from './denKitchen';
import { BEND_R, CAVITY, CONNECTOR_ANCHORS, DRIP_SPEC, FOOTING, GRATE, LINE, PIPE, PIPE_A, PIPE_C, SHELF, SLAB, STACK, STEP, TROUGH } from './denKitchenLayout';
import * as THREE from 'three';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

beforeAll(async () => {
  await initRapier();
});

describe('connector kit (P2-076)', () => {
  it('bendPath turns the way it says and measures its length', () => {
    const p = bendPath([0, 0], 0, [{ len: 1 }, { turn: -Math.PI / 2, radius: 0.5 }, { len: 0.5 }]);
    const end = p[p.length - 1];
    expect(end?.p[0]).toBeCloseTo(1.0, 3);
    expect(end?.p[1]).toBeCloseTo(1.5, 3);
    expect(end?.yaw).toBeCloseTo(Math.PI / 2, 6);
    expect(end?.s).toBeCloseTo(1 + (Math.PI / 2) * 0.5 + 0.5, 2);
  });

  it('a pipe liner faces its axis', () => {
    const g = sweepTube([[0, 0.1, 0], [0, 0.1, 1]], 0.2, 12);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) expect((pos.getX(i) - 0) * nor.getX(i) + (pos.getY(i) - 0.1) * nor.getY(i)).toBeLessThan(0);
    g.dispose();
  });

  it('the gutter run, the wall gap and the drain exit build parts and colliders; a 9 cm gap is a squeeze', () => {
    const k = new ConnectorKit();
    gutterRun(k, { id: 'gutter', a: [0, 0.5, 0], b: [0, 0.3, 1.5], w: 0.12, lip: 0.05, seed: 1 });
    expect(k.colliders.filter((c) => c.tag === 'gutter').length).toBe(3);
    expect(wallGap(k, { id: 'gap', at: [1, 0, 0], yaw: 0, w: 0.14, h: 0.09, thick: 0.12, wallW: 0.8, wallH: 0.6, seed: 2 })?.height).toBeCloseTo(0.09, 6);
    expect(wallGap(k, { id: 'door', at: [2, 0, 0], yaw: 0, w: 0.14, h: 0.2, thick: 0.12, wallW: 0.8, wallH: 0.6, seed: 2 })).toBeNull();
    expect(k.squeezeGaps.length).toBe(1);
    drainGrateExit(k, { x: 0, z: 0, y: 2, w: 0.27, depth: 0.3, light: 0xffffff, seed: 3 });
    const geos = k.pb.build();
    expect(geos.size).toBeGreaterThan(3);
    for (const g of geos.values()) g.dispose();
  });

  it('solid ground stays out of the open spaces and fills the rest', () => {
    const k = new ConnectorKit();
    const n = solidGround(k, { min: [-1, -1, -1], max: [1, 1, 1], cell: 0.1, margin: 0.02, open: [{ kind: 'box', min: [-0.3, -0.3, -0.3], max: [0.3, 0.3, 0.3] }] });
    expect(n).toBeGreaterThan(0);
    for (const c of k.colliders) {
      if (c.shape !== 'box') continue;
      const inside = [0, 1, 2].every((i) => Math.abs((c.pos[i] as number) - 0) < (c.half[i] as number) + 0.3);
      expect(inside, JSON.stringify(c)).toBe(false);
    }
  });

  it('solid ground fills exactly the cells every open space is far from (P7-098: the culled fill matches the full scan)', () => {
    const path = bendPath([-0.4, -0.3], Math.PI / 2, [{ len: 0.1 }, { turn: Math.PI / 2, radius: 0.3 }, { len: 1.7 }, { turn: -Math.PI / 2, radius: 0.35 }, { len: 0.9 }]);
    const open: OpenSpace[] = [...pathCapsules(path, 0.1, 0.13), { kind: 'box', min: [0.8, -0.12, 1.6], max: [2.4, 1.6, 3.1] }, { kind: 'box', min: [1.9, 1.59, 2.4], max: [2.17, 1.9, 2.67] }];
    const lo: V3 = [-1.6, -0.6, -1.4];
    const o = { min: lo, max: [3.6, 2.9, 4.3] as V3, cell: 0.1, margin: 0.02, open };
    const k = new ConnectorKit();
    solidGround(k, o);
    const c = o.cell;
    const n = [0, 1, 2].map((i) => Math.ceil(((o.max[i] as number) - (o.min[i] as number)) / c)) as [number, number, number];
    const covered = new Uint8Array(n[0] * n[1] * n[2]);
    for (const b of k.colliders) {
      if (b.shape !== 'box') continue;
      const b0 = [0, 1, 2].map((i) => Math.round(((b.pos[i] as number) - (b.half[i] as number) - (o.min[i] as number)) / c));
      const b1 = [0, 1, 2].map((i) => Math.round(((b.pos[i] as number) + (b.half[i] as number) - (o.min[i] as number)) / c));
      for (let l = b0[2] as number; l < (b1[2] as number); l++) for (let j = b0[1] as number; j < (b1[1] as number); j++) for (let i = b0[0] as number; i < (b1[0] as number); i++) { const at = (l * n[1] + j) * n[0] + i; covered[at] = (covered[at] ?? 0) + 1; }
    }
    const limit = (c * Math.sqrt(3)) / 2 + o.margin;
    let solid = 0;
    for (let l = 0; l < n[2]; l++) {
      for (let j = 0; j < n[1]; j++) {
        for (let i = 0; i < n[0]; i++) {
          const p: V3 = [lo[0] + (i + 0.5) * c, lo[1] + (j + 0.5) * c, lo[2] + (l + 0.5) * c];
          const want = Math.min(...open.map((sp) => openDistance(sp, p))) > limit ? 1 : 0;
          solid += want;
          expect(covered[(l * n[1] + j) * n[0] + i], `cell ${i},${j},${l}`).toBe(want);
        }
      }
    }
    expect(solid).toBeGreaterThan(1000);
  });

  it('open spaces measure signed distance', () => {
    expect(openDistance({ kind: 'box', min: [0, 0, 0], max: [1, 1, 1] }, [0.5, 0.5, 0.5])).toBeLessThan(0);
    expect(openDistance({ kind: 'box', min: [0, 0, 0], max: [1, 1, 1] }, [2, 0.5, 0.5])).toBeCloseTo(1, 6);
    expect(openDistance({ kind: 'capsule', a: [0, 0, 0], b: [0, 0, 1], r: 0.1 }, [0.3, 0, 0.5])).toBeCloseTo(0.2, 6);
  });
});

describe('conn_den_kitchen layout', () => {
  it('has both ends of its connector, inside the pipe or the cavity', () => {
    const def = CONNECTORS.find((d) => d.id === 'conn_den_kitchen');
    for (const e of def?.ends ?? []) for (const a of [e.spawn, e.short, e.exit]) expect(CONNECTOR_ANCHORS[a], a).toBeDefined();
  });

  it('keeps every move in reach: a 9 cm squeeze, a grabbable footing from the floor and the trough, a jump short of the step', () => {
    expect(SLAB.gap).toBeCloseTo(0.09, 6);
    // 0.45 m of straight pipe behind the squeeze mouth (the squeeze camera's arm).
    expect(SLAB.x0 - 0.04 - PIPE_C.x0).toBeGreaterThanOrEqual(0.45);
    // Ledge grab reach: the full jump apex 0.495 m plus 0.155 m.
    expect(FOOTING.top).toBeLessThanOrEqual(0.495 + 0.155);
    expect(FOOTING.top - TROUGH.floor).toBeLessThanOrEqual(0.495 + 0.155);
    // The gap the conduit crosses is not a standing jump.
    expect(STEP.x0 - FOOTING.x1).toBeGreaterThan(0.6);
    expect(LINE.x0).toBeLessThan(FOOTING.x1);
    expect(LINE.x1).toBeGreaterThan(STEP.x0);
    expect(STACK.top).toBe(SHELF.top);
    expect(GRATE.x).toBeGreaterThan(SHELF.x0);
    expect(PIPE.ceiling - 0.09).toBeGreaterThan(0.12);
    expect(DRIP_SPEC.height).toBeGreaterThan(1);
    expect(CAVITY.ceiling - SHELF.top).toBeGreaterThanOrEqual(0.25);
    expect(PIPE_A.z1 + BEND_R).toBeCloseTo(PIPE_C.z, 6);
  });

  it('builds: the walk is free of colliders, the walls and ground are not, traversal data is there', async () => {
    const built = await connDenKitchen.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
    const physics = new PhysicsWorld();
    try {
      physics.addStatics(built.colliders);
      physics.step();
      // Free space a rat walks through (8 cm up): along the pipe, under the slab at 4 cm, the cavity floor, footing, step, shelf.
      const free: Array<[number, number, number]> = [
        [0, 0.08, 0.45],
        [0, 0.08, 1.5],
        [0.2, 0.08, 2.3],
        [PIPE_C.x0 + 0.2, 0.08, PIPE_C.z],
        [(SLAB.x0 + SLAB.x1) / 2, 0.04, PIPE_C.z],
        [CAVITY.x0 + 0.3, 0.08, 2.25],
        [FOOTING.x0 + 0.15, FOOTING.top + 0.08, 2.25],
        [STEP.x0 + 0.1, STEP.top + 0.08, 2.2],
        [GRATE.x, SHELF.top + 0.08, GRATE.z],
      ];
      for (const p of free) expect(physics.sphereTouchesWorld({ x: p[0], y: p[1], z: p[2] }, 0.02), JSON.stringify(p)).toBe(false);
      // Solid where the camera must never go: inside the ground beside the pipe, behind the walls, above the slab.
      const solid: Array<[number, number, number]> = [
        [0.6, 0.12, 1.0],
        [-0.6, 0.12, 1.0],
        [CAVITY.x0 - 0.5, 1.0, 2.4],
        [CAVITY.x1 + 0.5, 1.0, 2.4],
        [2.0, CAVITY.ceiling + 0.6, 2.4],
      ];
      for (const p of solid) expect(physics.sphereTouchesWorld({ x: p[0], y: p[1], z: p[2] }, 0.01), JSON.stringify(p)).toBe(true);
      expect(built.poles?.map((p) => p.id)).toEqual(['stack']);
      expect(built.balanceLines?.map((l) => l.id)).toEqual(['conduit']);
      expect(built.squeezeGaps?.[0]?.height).toBeCloseTo(0.09, 6);
      expect(built.hazards?.[0]?.id).toBe('drip');
      // The camera guide looks along the pipe the way the rat faces, and lets go in the cavity.
      expect(built.cameraGuide?.([0, 0, 1], 0.1)).toBeCloseTo(0, 3);
      expect(Math.abs(built.cameraGuide?.([0, 0, 1], Math.PI) ?? 0)).toBeCloseTo(Math.PI, 3);
      expect(built.cameraGuide?.([CAVITY.x0 + 0.5, 0, 2.3], 0)).toBeNull();
    } finally {
      physics.dispose();
      built.dispose();
    }
  });
});
