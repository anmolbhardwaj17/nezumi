import * as THREE from 'three';
import { hashNoise, type PartBuilder } from '../../prefabs/parts';

/**
 * The receipt nest (P2-114): a soft low mound of shredded receipt paper with a shallow bed in the middle, covered in
 * thin curled strips that lie on it. Everything has smooth normals (no facets: the old crumpled lathe was `flat()` shaded
 * and read as a faceted low poly rock next to the painted title). The rim stays well under a rat's back (0.07 m), so a
 * rat in the bed sits on top of the paper and the rim never hides it from the follow camera. Unscaled numbers; the den
 * places it at 0.85 (Haru), 0.8 (spares) and 0.62 (pups).
 */
export const NEST = {
  /** Outer edge on the floor. */
  radius: 0.3,
  /** Rim crest: radius and height before the lumps (lumps add up to 30%). */
  rimR: 0.2,
  rimH: 0.042,
  /** The flat bed in the middle (a thin layer, so the paws sit on the paper). */
  bedR: 0.1,
  bedH: 0.004,
  /** Strips: how many, and how high the curled end of one lifts off the surface. */
  strips: 34,
  curl: 0.006,
  /** Rings and segments of the mound grid. */
  rings: 10,
  segments: 32,
  /** Height of the small paper clumps on the mound. */
  clump: 0.0035,
} as const;

/**
 * Haru's nest is placed at this scale (the spares at 0.8, the pups' at 0.62). P2-114 attempt 2: 0.85 filled a quarter of
 * the opening frame and drew the eye away from Haru; at 0.52 it is a 31 cm bed she lies across.
 */
export const HARU_NEST_SCALE = 0.52;

/** Max of the lump factor (1 + 0.15 + 0.08 + 0.05). */
export const NEST_LUMP_MAX = 1.28;

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** The mound's lumps round the ring (periodic in the angle, so the seam is invisible). */
function lump(a: number): number {
  return 1 + 0.15 * Math.sin(3 * a + 0.7) + 0.08 * Math.sin(5 * a + 2.1) + 0.05 * Math.sin(8 * a + 4.0);
}

/** Height of the paper surface at radius r (m) and angle a (rad), unscaled. 0 outside the nest. */
export function nestHeight(r: number, a: number): number {
  const R = outline(a);
  if (r >= R) return 0;
  const rimR = NEST.rimR + 0.012 * Math.sin(4 * a + 1.3);
  const top = NEST.rimH * lump(a);
  // Small paper clumps all over the mound (none at the floor edge, so it still meets the floor).
  const clump = NEST.clump * Math.sin(a * 5 + r * 37) * Math.sin(a * 4 - r * 53 + 1.3) * smooth((R - r) / 0.04);
  if (r >= rimR) {
    // Outer slope: a rounded roll down to the floor (steeper at the floor, flat at the crest).
    const t = (R - r) / (R - rimR);
    return top * (1 - (1 - t) ** 2.4) + clump;
  }
  if (r > NEST.bedR) return NEST.bedH + (top - NEST.bedH) * smooth((r - NEST.bedR) / (rimR - NEST.bedR)) + clump;
  return NEST.bedH + clump * 0.4;
}

/** Highest point of the built nest (mound plus the strips lying on it), unscaled. */
export const NEST_TOP = NEST.rimH * NEST_LUMP_MAX + NEST.clump + NEST.curl + 0.002;

/** Outer edge radius at angle a: an uneven, hand made outline. */
function outline(a: number): number {
  return NEST.radius + 0.012 * Math.sin(2 * a + 0.4) + 0.009 * Math.sin(3 * a + 1.9) + 0.005 * Math.sin(7 * a + 0.3);
}

const heightAt = (x: number, z: number): number => nestHeight(Math.hypot(x, z), Math.atan2(z, x));

/** The mound: a polar grid with one shared seam (smooth normals all round), baked strand streaks and a darker bed. */
function mound(): THREE.BufferGeometry {
  const { rings, segments } = NEST;
  const pos: number[] = [0, NEST.bedH, 0];
  const shade: number[] = [0.78];
  for (let i = 1; i <= rings; i++) {
    // Rings bunch up toward the crest and the edge, where the profile bends.
    const u = i / rings;
    for (let k = 0; k < segments; k++) {
      const a = (k / segments) * Math.PI * 2;
      const R = outline(a);
      const r = R * (1 - (1 - u) ** 1.35);
      pos.push(Math.cos(a) * r, nestHeight(r * 0.9999, a), Math.sin(a) * r);
      // Strands: fine streaks running round the ring, a little darker in the bed (it is in its own shadow).
      const streak = 0.93 + 0.1 * hashNoise(k, i, 3);
      shade.push(streak * (0.8 + 0.2 * smooth((r - NEST.bedR * 0.6) / (NEST.rimR - NEST.bedR * 0.6))));
    }
  }
  const idx: number[] = [];
  const v = (i: number, k: number): number => (i === 0 ? 0 : 1 + (i - 1) * segments + (((k % segments) + segments) % segments));
  for (let k = 0; k < segments; k++) idx.push(0, v(1, k + 1), v(1, k));
  for (let i = 1; i < rings; i++) {
    for (let k = 0; k < segments; k++) {
      idx.push(v(i, k), v(i, k + 1), v(i + 1, k));
      idx.push(v(i + 1, k), v(i, k + 1), v(i + 1, k + 1));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * One shredded strip lying on the mound: a thin ribbon (top and underside, 0.8 mm apart) that follows the surface, bends
 * in its own plane and curls up at one end. Smooth normals on each face.
 */
function strip(i: number, segs = 3): THREE.BufferGeometry {
  const rnd = (j: number): number => (hashNoise(i, j, 11) + 1) / 2;
  // Where it lies: mostly on the mound, a few in the bed.
  const inBed = i % 9 === 0;
  // Every fifth one hangs over the outer edge onto the floor, so the outline is ragged paper, not a clean ring.
  const overEdge = i % 5 === 1;
  const a0 = (i / NEST.strips) * Math.PI * 2 + rnd(2) * 0.5;
  const r0 = inBed ? 0.02 + rnd(1) * (NEST.bedR - 0.02) : overEdge ? outline(a0) - 0.025 + rnd(1) * 0.02 : NEST.bedR + rnd(1) * (NEST.radius * 0.92 - NEST.bedR);
  // Mostly round the ring (a woven nest), some across it. Heading th points along (sin th, cos th): the ring's tangent at a0
  // is th = -a0, the radial direction th = PI / 2 - a0.
  const across = overEdge ? rnd(3) < 0.7 : rnd(3) < 0.25;
  const theta0 = (across ? Math.PI / 2 - a0 : -a0) + (rnd(4) - 0.5) * 1.1 + (rnd(5) < 0.5 ? Math.PI : 0);
  const len = 0.05 + rnd(6) * 0.05;
  const w = 0.006 + rnd(7) * 0.004;
  const bend = (rnd(8) - 0.5) * 22;
  const curlEnd = rnd(9) < 0.5 ? 0 : 1;
  const curl = rnd(10) < 0.7 ? NEST.curl * (0.4 + 0.6 * rnd(11)) : 0;
  const twist = (rnd(12) - 0.5) * 0.6;
  // Start so the strip's middle sits at (r0, a0).
  let x = Math.cos(a0) * r0 - (Math.sin(theta0 + (bend * len) / 4) * len) / 2;
  let z = Math.sin(a0) * r0 - (Math.cos(theta0 + (bend * len) / 4) * len) / 2;
  const top: number[] = [];
  const bot: number[] = [];
  for (let j = 0; j <= segs; j++) {
    const s = j / segs;
    const th = theta0 + bend * len * s;
    const dx = Math.sin(th);
    const dz = Math.cos(th);
    // Left of the heading (n = (-dz, dx) makes the top face point up with the index order below).
    const nx = -dz * (w / 2);
    const nz = dx * (w / 2);
    const e = curlEnd === 1 ? s : 1 - s;
    const lift = 0.0012 + curl * Math.max(0, (e - 0.55) / 0.45) ** 2;
    const tilt = twist * w * (s - 0.5);
    const yl = heightAt(x + nx, z + nz) + lift + tilt;
    const yr = heightAt(x - nx, z - nz) + lift - tilt;
    top.push(x + nx, yl, z + nz, x - nx, yr, z - nz);
    bot.push(x + nx, yl - 0.0008, z + nz, x - nx, yr - 0.0008, z - nz);
    x += dx * (len / segs);
    z += dz * (len / segs);
  }
  const n = (segs + 1) * 2;
  const idx: number[] = [];
  for (let j = 0; j < segs; j++) {
    const l0 = j * 2;
    const r0i = j * 2 + 1;
    const l1 = (j + 1) * 2;
    const r1 = (j + 1) * 2 + 1;
    idx.push(l0, l1, r0i, r0i, l1, r1);
    // Underside: the same quads, reversed.
    idx.push(n + l0, n + r0i, n + l1, n + r0i, n + r1, n + l1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...top, ...bot], 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Old receipt paper, slept on: greyed creams and tea browns, a few faded pink and blue carbon copies. P2-114 attempt 2:
 * the bright creams were the brightest thing in the opening frame (a bowl of noodles), so the pile is a step darker than
 * Haru and close in tone, strip to strip.
 */
const STRIP_TINTS = [0x8a8274, 0x7e766a, 0x92897a, 0x787064, 0x868072, 0x8a7c78, 0x746c62, 0x7c8288, 0x847c70] as const;

/** Builds the nest into `b`: the soft mound in warm packed paper, then the strips on top. */
export function buildNest(b: PartBuilder): void {
  b.add('shreds', 0x6c665c, mound());
  // The loose strips use the same surface (one draw call per nest batch): a strip is a ribbon cut from the same paper.
  for (let i = 0; i < NEST.strips; i++) b.add('shreds', STRIP_TINTS[i % STRIP_TINTS.length] ?? 0xf0e8d6, strip(i));
}
