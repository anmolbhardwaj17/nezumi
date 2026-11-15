import { describe, expect, it } from 'vitest';
import { boundsOf, PartBuilder } from '../../prefabs/parts';
import { dressFootprints, halfDressingDef, LITTER, SG_DRESS, SG_DRESS_PREFABS } from './dressing';
import {
  ALLEY,
  BIKE_LANE_Z,
  BIKES,
  CABINET,
  CAN_CRATE,
  DRAIN_A,
  DRAIN_B,
  DRAINPIPE,
  FLOOR_SURFACES,
  KOBAN,
  LADDER,
  NOBORI,
  PACHINKO,
  RAMEN,
  RECYCLE_BIN,
  SG,
  SHOTENGAI_ANCHORS,
  SHOTENGAI_HIDE_SPOTS,
  SHUTTER_GAP,
  TOBACCO,
  UMBRELLA_STAND,
  VENDING,
  VENDING_FRONT,
  WALKWAY,
  halfOf,
} from './layout';

type Rect = { min: [number, number]; max: [number, number] };
const overlaps = (a: Rect, b: Rect): boolean => a.min[0] < b.max[0] && a.max[0] > b.min[0] && a.min[1] < b.max[1] && a.max[1] > b.min[1];
const inside = (r: Rect, x: number, z: number, m = 0): boolean => x > r.min[0] - m && x < r.max[0] + m && z > r.min[1] - m && z < r.max[1] + m;

/** What the P7-277 dressing must leave free on the floor (x then z). */
const KEEP: Array<{ id: string } & Rect> = [
  { id: 'ramen door', min: [RAMEN.door.x0 - 0.15, -4], max: [RAMEN.door.x1 + 0.15, -3.2] },
  { id: 'drainpipe', min: [DRAINPIPE.x - 0.3, -4], max: [DRAINPIPE.x + 0.3, -3.3] },
  { id: 'vending row', min: [VENDING.xs[0] - VENDING.w / 2 - 0.1, VENDING_FRONT - 0.4], max: [VENDING.xs[3] + VENDING.w / 2 + 0.1, 4] },
  { id: 'tobacco', min: [TOBACCO.x - TOBACCO.w / 2 - 0.4, TOBACCO.back - TOBACCO.d - 0.8], max: [TOBACCO.x + TOBACCO.w / 2 + 0.4, 4] },
  { id: 'recycle bin and route B', min: [RECYCLE_BIN.x0 - 0.6, 3.0], max: [BIKES.rail.x1 + 0.3, 4] },
  { id: 'bikes', min: [BIKES.xs[0] - 0.9, 1.8], max: [BIKES.xs[3] + 0.9, 4] },
  { id: 'umbrella stand hide', min: [UMBRELLA_STAND.x - 0.3, 3.2], max: [UMBRELLA_STAND.x + 0.3, 4] },
  { id: 'pawn gap', min: [SHUTTER_GAP.x0 - 0.4, -4], max: [SHUTTER_GAP.x1 + 0.4, -3.0] },
  { id: 'can crate', min: [CAN_CRATE.x - 0.6, 2.4], max: [CAN_CRATE.x + 0.6, 4] },
  // P7-277b: the way into the alley up to its link spot (z 4.3) and the arrival camera behind it.
  { id: 'alley mouth', min: [ALLEY.x0 - 0.05, 2.8], max: [ALLEY.x1 - 0.02, 5.1] },
  // P7-277b: the doors and the walkers' way to them (the display windows either side may have things in front).
  { id: 'pachinko doors', min: [PACHINKO.door.x0 - 0.2, -4], max: [PACHINKO.door.x1 + 0.2, -2.6] },
  // Hidden cheese spots (M04 cheese_pharmacy, M11 and M50 cheese_window) and the way to them.
  { id: 'cheese window', min: [24.4, -3.9], max: [25.2, -3.2] },
  { id: 'cheese pharmacy', min: [9.95, -3.9], max: [10.55, -3.2] },
  // M09's line along the north row from the pawn shop's gap to the noren (gapToNoren: z -3.45 to -3.4).
  { id: 'M09 north path', min: [7.0, -3.47], max: [10.95, -3.25] },
  { id: 'nobori', min: [NOBORI.x - 0.4, -4], max: [NOBORI.x + 0.4, -3.0] },
  { id: 'ladder', min: [LADDER.x0 - 0.4, -4], max: [LADDER.x1 + 0.5, -3.0] },
  { id: 'koban door', min: [KOBAN.door.x0 - 0.2, 1.6], max: [KOBAN.door.x1 + 0.15, KOBAN.z0] },
  { id: 'cabinet', min: [CABINET.x0 - 0.2, CABINET.z0 - 0.2], max: [CABINET.x1 + 0.2, 4] },
  { id: 'drain a', min: [DRAIN_A.x - 0.6, DRAIN_A.z - 0.4], max: [DRAIN_A.x + 0.6, DRAIN_A.z + 0.4] },
  { id: 'drain b', min: [DRAIN_B.x - 0.6, DRAIN_B.z - 0.4], max: [DRAIN_B.x + 0.6, DRAIN_B.z + 0.4] },
  ...FLOOR_SURFACES.map((f) => ({ id: f.id, min: f.min, max: f.max })),
];

describe('shotengai dressing (P7-277)', () => {
  it('prefab sizes match the declared size (5 percent)', () => {
    for (const d of SG_DRESS_PREFABS.filter((x) => !x.id.endsWith('_e'))) {
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      const box = boundsOf(geos.values());
      const measured = [box.max.x - box.min.x, box.max.y, box.max.z - box.min.z];
      measured.forEach((m, i) => expect(Math.abs(m - (d.size[i] as number)), `${d.id} axis ${i}: ${m.toFixed(3)} vs ${d.size[i]}`).toBeLessThanOrEqual(Math.max(0.01, (d.size[i] as number) * 0.05)));
      geos.forEach((g) => g.dispose());
    }
  });

  it('the floor dressing keeps off routes, fronts, mats, drains and mission spots', () => {
    const feet = dressFootprints();
    for (const f of feet) {
      for (const k of KEEP) expect(overlaps(f, k), `${f.id} at ${f.min.map((v) => v.toFixed(2))} overlaps ${k.id}`).toBe(false);
      // Against the shop fronts, out of the bike lane (an officer rides |z| 1.4) and inside the arcade.
      expect(Math.min(Math.abs(f.min[1]), Math.abs(f.max[1])), f.id).toBeGreaterThan(BIKE_LANE_Z + 0.9);
      const inAlley = f.min[0] >= ALLEY.x0 && f.max[0] <= ALLEY.x1;
      expect(Math.max(Math.abs(f.min[1]), Math.abs(f.max[1])), f.id).toBeLessThanOrEqual(inAlley ? SG.front + ALLEY.depth : SG.front + 0.01);
      expect(f.min[0]).toBeGreaterThan(0.3);
      expect(f.max[0]).toBeLessThan(SG.x1 - 0.3);
      for (const [name, a] of Object.entries(SHOTENGAI_ANCHORS)) {
        if (a.pos[1] > 0.05) continue;
        expect(inside(f, a.pos[0], a.pos[2], 0.15), `${f.id} sits on anchor ${name}`).toBe(false);
      }
      for (const h of SHOTENGAI_HIDE_SPOTS) expect(inside(f, h.pos[0], h.pos[2], 0.2), `${f.id} on hide ${h.id}`).toBe(false);
    }
    for (let i = 0; i < feet.length; i++) for (let j = i + 1; j < feet.length; j++) expect(overlaps(feet[i] as Rect, feet[j] as Rect), `${feet[i]?.id} and ${feet[j]?.id}`).toBe(i < 0);
  });

  it('the loose pieces keep off hide spots, ground anchors, the walkway middle and its stops (P7-277b)', () => {
    for (const l of LITTER) {
      if ((l.y ?? 0) > 1) {
        // On the roof walkway: by a kick plate (the deck's middle, where the rat, the worker and the hook spots are, stays free).
        expect(Math.abs(l.z - (WALKWAY.z0 + WALKWAY.z1) / 2), l.id).toBeGreaterThan(0.2);
        expect(l.z).toBeGreaterThan(WALKWAY.z0);
        expect(l.z).toBeLessThan(WALKWAY.z1);
        continue;
      }
      for (const h of SHOTENGAI_HIDE_SPOTS) expect(Math.hypot(l.x - h.pos[0], l.z - h.pos[2]), `${l.id} on hide ${h.id}`).toBeGreaterThan(0.3);
      for (const [name, a] of Object.entries(SHOTENGAI_ANCHORS)) if (a.pos[1] < 0.05) expect(Math.hypot(l.x - a.pos[0], l.z - a.pos[2]), `${l.id} on ${name}`).toBeGreaterThan(0.25);
      expect(Math.abs(l.z), `${l.id} in the bike lane`).toBeGreaterThan(BIKE_LANE_Z + 0.5);
    }
  });

  it('builds one wall prefab per half, only from the shutters down to the floor', () => {
    const spans = [
      { row: -1 as const, x0: 0.15, x1: 3.85, y0: 0 },
      { row: 1 as const, x0: 24.15, x1: 27.85, y0: 0 },
      { row: 1 as const, x0: 28.15, x1: 31.85, y0: 1.1 },
    ];
    for (const half of ['west', 'east'] as const) {
      const d = halfDressingDef(half, spans);
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      const box = boundsOf(geos.values());
      // In the half's own frame (placed at its x0), up to the conduits' top, nothing behind the shop fronts.
      expect(box.min.x).toBeGreaterThan(-0.5);
      expect(box.max.x).toBeLessThan(20.5);
      expect(box.max.y).toBeLessThanOrEqual(3.01);
      expect(Math.max(-box.min.z, box.max.z)).toBeLessThan(SG.front);
      expect([...geos.keys()].sort()).toEqual(['dust', 'enamel', 'metal', 'paint']);
      geos.forEach((g) => g.dispose());
    }
  });

  it('the east copies keep every part but the dust films', () => {
    for (const d of SG_DRESS_PREFABS.filter((x) => x.id.endsWith('_e'))) {
      const base = SG_DRESS_PREFABS.find((x) => x.id === d.id.slice(0, -2));
      expect(base, d.id).toBeDefined();
      const a = new PartBuilder();
      base?.build(a);
      const e = new PartBuilder();
      d.build(e);
      expect(e.parts.some((p) => p.mat === 'dust'), d.id).toBe(false);
      expect(e.parts.length).toBe(a.parts.filter((p) => p.mat !== 'dust').length);
    }
  });

  it('meters and outlets stand on piers in their half', () => {
    for (const m of [...SG_DRESS.meters, ...SG_DRESS.outlets]) {
      expect(m.x % SG.bay).toBe(0);
      expect(m.x).toBeGreaterThan(0);
      expect(m.x).toBeLessThan(SG.x1);
      expect(['west', 'east']).toContain(halfOf(m.x));
    }
  });
});
