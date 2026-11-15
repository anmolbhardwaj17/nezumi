import { describe, expect, it } from 'vitest';
import { DEN_DRESS, DEN_DRESS_PREFABS, denDressing } from './dressing';
import { CHEST, CHEST_GAP, BRIDGE, DEN, DEN_ANCHORS, DEN_HIDE_SPOTS, DEN_HUB, ROUTE_BENCH, ROUTE_PANTRY, SCATTER_AVOID, SHELVES } from './layout';

/** Distance from point p to the segment a-b (x, z). */
function segDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dz * t));
}

/** P7-281: the hub floor and upper brick dressing stays off every walk, anchor, hide spot, nest and furniture footprint. */
describe('den dressing', () => {
  const floor = DEN_DRESS.floor.map((f) => ({ id: f.id, x: f.x, z: f.z, r: f.r }));
  const loose = DEN_DRESS.loose.map((l) => ({ id: l.id, x: l.x, z: l.z, r: 0.07 }));

  it('floor pieces stay out of the scatter avoid footprints (furniture, trench, runner, towel, nests, Tetsu mat)', () => {
    for (const f of [...floor, ...loose]) {
      for (const a of SCATTER_AVOID) {
        const nx = Math.max(a.min[0], Math.min(f.x, a.max[0]));
        const nz = Math.max(a.min[1], Math.min(f.z, a.max[1]));
        expect(Math.hypot(f.x - nx, f.z - nz), `${f.id} at ${f.x}, ${f.z} vs avoid ${JSON.stringify(a)}`).toBeGreaterThan(f.r);
      }
      expect(f.x - f.r, f.id).toBeGreaterThan(DEN.x0);
      expect(f.x + f.r, f.id).toBeLessThan(DEN.x1);
      expect(f.z - f.r, f.id).toBeGreaterThan(DEN.z0);
      expect(f.z + f.r, f.id).toBeLessThan(DEN.z1);
    }
  });

  it('floor pieces clear every floor anchor, the clan spots, the hide spots and the route starts', () => {
    const spots: Array<[string, number, number]> = [
      ...Object.entries(DEN_ANCHORS).filter(([, a]) => a.pos[1] <= 0.05).map(([n, a]): [string, number, number] => [n, a.pos[0], a.pos[2]]),
      ...Object.entries(DEN_HUB).map(([n, h]): [string, number, number] => [`hub ${n}`, h.x, h.z]),
      ['route_bench', ROUTE_BENCH.start[0], ROUTE_BENCH.start[1]],
      ['route_pantry', ROUTE_PANTRY.start[0], ROUTE_PANTRY.start[1]],
    ];
    for (const f of [...floor, ...loose]) {
      for (const [n, x, z] of spots) expect(Math.hypot(f.x - x, f.z - z), `${f.id} vs ${n}`).toBeGreaterThan(f.r + 0.12);
      for (const h of DEN_HIDE_SPOTS) expect(Math.hypot(f.x - h.pos[0], f.z - h.pos[2]), `${f.id} vs ${h.id}`).toBeGreaterThan(f.r + h.radius);
    }
  });

  it("floor pieces stay off M01's walk from the drawer slot to the wet pipe", () => {
    const from: [number, number] = [CHEST_GAP.b[0], CHEST.gapZ];
    const to: [number, number] = [BRIDGE.x0, BRIDGE.z];
    for (const f of [...floor, ...loose]) expect(segDist([f.x, f.z], from, to), f.id).toBeGreaterThan(f.r + 0.15);
  });

  it('wall pieces hang on the north wall over the shelves (clear of the jars and a rat on the board) and under the vault', () => {
    const sizes = new Map(DEN_DRESS_PREFABS.map((d) => [d.id, d.size]));
    const spans: Array<[number, number, number, number, string]> = [];
    for (const w of DEN_DRESS.wall) {
      const s = sizes.get(w.id);
      if (!s) throw new Error(w.id);
      const x0 = w.x - s[0] / 2;
      const x1 = w.x + s[0] / 2;
      const top = w.y + s[1];
      expect(top, w.id).toBeLessThan(DEN.wallTop - 0.1);
      for (const sh of SHELVES) if (x1 > sh.x0 && x0 < sh.x1) expect(w.y - sh.top, `${w.id} over ${sh.id}`).toBeGreaterThan(0.18);
      // Out from the wall no more than 2 cm (the shelf run's camera never meets them).
      expect(s[2], w.id).toBeLessThan(0.02);
      spans.push([x0, x1, w.y, top, w.id]);
    }
    for (let i = 0; i < spans.length; i++) {
      for (let j = i + 1; j < spans.length; j++) {
        const [a0, a1, ay0, ay1, an] = spans[i]!;
        const [b0, b1, by0, by1, bn] = spans[j]!;
        expect(a1 <= b0 || b1 <= a0 || ay1 <= by0 || by1 <= ay0, `${an} overlaps ${bn}`).toBe(true);
      }
    }
  });

  it('places every piece, wall pieces flat on the north wall', () => {
    const p = denDressing();
    expect(p.length).toBe(DEN_DRESS.floor.length + DEN_DRESS.loose.length + DEN_DRESS.wall.length);
    for (const w of p.filter((q) => q.pos[1] > 0)) expect(w.pos[2]).toBe(DEN.z0);
  });
});
