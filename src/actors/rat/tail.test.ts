import { describe, expect, it } from 'vitest';
import { VerletChain, type V3 } from './tail';

const SEG = 0.024;
const N = 8;

/** Rest targets: a straight tail behind the root along -z. */
function restTargets(root: V3): V3[] {
  return Array.from({ length: N + 1 }, (_, i) => ({ x: root.x, y: root.y, z: root.z - i * SEG }));
}

function segmentLengths(c: VerletChain): number[] {
  const out: number[] = [];
  for (let i = 0; i < c.n - 1; i++) {
    const a = c.point(i);
    const b = c.point(i + 1);
    out.push(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return out;
}

describe('VerletChain (rat tail)', () => {
  it('stays at rest when the root does not move', () => {
    const root = { x: 0, y: 0.05, z: 0 };
    const c = new VerletChain(new Array<number>(N).fill(SEG), root, { x: 0, y: 0, z: -1 });
    for (let i = 0; i < 120; i++) c.step(1 / 60, root, restTargets(root), { groundY: -1 });
    const tip = c.point(N);
    expect(tip.x).toBeCloseTo(0, 3);
    expect(tip.z).toBeCloseTo(-N * SEG, 3);
  });

  it('lags behind when the root moves sideways, then catches up', () => {
    let root = { x: 0, y: 0.05, z: 0 };
    const c = new VerletChain(new Array<number>(N).fill(SEG), root, { x: 0, y: 0, z: -1 });
    let maxLag = 0;
    for (let i = 0; i < 40; i++) {
      root = { ...root, x: root.x + 1.8 / 60 };
      c.step(1 / 60, root, restTargets(root), { groundY: -1 });
      maxLag = Math.max(maxLag, root.x - c.point(N).x);
    }
    // The tip trails the root by several centimeters while the rat sprints sideways.
    expect(maxLag).toBeGreaterThan(0.02);
    for (let i = 0; i < 180; i++) c.step(1 / 60, root, restTargets(root), { groundY: -1 });
    expect(Math.abs(c.point(N).x - root.x)).toBeLessThan(0.005);
  });

  it('moves the free points (not just the root) when the root moves', () => {
    let root = { x: 0, y: 0.05, z: 0 };
    const c = new VerletChain(new Array<number>(N).fill(SEG), root, { x: 0, y: 0, z: -1 });
    const before = c.point(4);
    for (let i = 0; i < 10; i++) {
      root = { ...root, x: root.x + 0.03 };
      c.step(1 / 60, root, restTargets(root), { groundY: -1 });
    }
    expect(c.point(4).x).toBeGreaterThan(before.x + 0.01);
  });

  it('keeps every segment length while whipped around', () => {
    let root = { x: 0, y: 0.05, z: 0 };
    const c = new VerletChain(new Array<number>(N).fill(SEG), root, { x: 0, y: 0, z: -1 });
    for (let i = 0; i < 300; i++) {
      root = { x: Math.sin(i * 0.2) * 0.08, y: 0.05, z: i * 0.03 };
      c.step(1 / 60, root, restTargets(root), { groundY: 0 });
      for (const len of segmentLengths(c)) expect(Math.abs(len - SEG)).toBeLessThan(1e-6);
    }
  });

  it('never goes through the floor', () => {
    const root = { x: 0, y: 0.03, z: 0 };
    const c = new VerletChain(new Array<number>(N).fill(SEG), root, { x: 0, y: 0, z: -1 });
    const low = restTargets(root).map((p, i) => ({ ...p, y: -0.1 * i }));
    for (let i = 0; i < 100; i++) c.step(1 / 60, root, low, { groundY: 0, radiusTip: 0.002, radiusBase: 0.006 });
    for (let i = 1; i < c.n; i++) expect(c.point(i).y).toBeGreaterThanOrEqual(0.0015);
  });

  it('keeps the tail out of a wall with the collide hook (chain only)', () => {
    const wallZ = -0.1;
    const collide = (from: V3, to: V3, r: number): V3 | null => (to.z < wallZ + r ? { x: to.x, y: to.y, z: wallZ + r } : (void from, null));
    let root = { x: 0, y: 0.05, z: 0 };
    const c = new VerletChain(new Array<number>(N).fill(SEG), root, { x: 0, y: 0, z: -1 });
    for (let i = 0; i < 120; i++) {
      root = { ...root, x: Math.sin(i * 0.2) * 0.05 };
      c.step(1 / 60, root, restTargets(root), { groundY: -1, collide });
      for (let k = 1; k < c.n; k++) expect(c.point(k).z).toBeGreaterThanOrEqual(wallZ + 0.0019 - 1e-9);
    }
  });
});
