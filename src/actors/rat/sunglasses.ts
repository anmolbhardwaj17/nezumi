import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Cosmetic } from './ratModel';

/**
 * Haru's sunglasses (P2-154), after the key art: round dark lenses in a thin gold wire frame, a bridge arched over the
 * snout and temple arms back along the head to the ears. Everything is in `eyes` socket space (the point between the
 * eyes at eye height, +z forward, +x the rat's left; meters at scale 1).
 *
 * The rat's beady eyes sit on the sides of a head about as wide as they are apart, so the lenses are wrap shades: each
 * faces 45 degrees out from forward and 10 degrees up and stands clear of the fur in front of its eye (every point of the
 * lens is at least `SUNGLASSES.gap` outside Haru's body field, checked in sunglasses.test.ts). The bridge and arms are
 * curves held a millimetre off the fur. One mesh with vertex colours: one draw call. The lens and frame differ by a
 * per vertex flag the shader reads (glossy lens, satin gold), and a soft painted catch light in the lens's upper outer
 * quarter keeps the lens reading as glass in a dark scene.
 */
export const SUNGLASSES = {
  /** Lens radius (m) and how far its front bulges (dome). */
  R: 0.0064,
  dome: 0.0007,
  /** Lens thickness at the rim (front to back face). */
  thick: 0.0006,
  /** Lens normal: yaw out from forward and pitch up (rad). */
  yaw: (45 * Math.PI) / 180,
  pitch: (10 * Math.PI) / 180,
  /** Left lens centre (socket space; the right one is mirrored). */
  centre: [0.0172, 0.0015, 0.0075] as const,
  /** Rim wire radius, bridge and arm wire radius. */
  rim: 0.00058,
  wire: 0.0005,
  /** Minimum clearance of the lens from the body field (the test checks it, with the brows raised). */
  gap: 0.0012,
  /** Where the bridge leaves each rim (angle from the outward horizontal, through up, rad). */
  bridgeAt: (140 * Math.PI) / 180,
  /** Where the arm leaves each rim. */
  hingeAt: (12 * Math.PI) / 180,
  /** Bridge crest over the snout midline (socket space y, z). */
  crest: [0.0082, 0.0108] as const,
  /** Arm path behind the hinge, left side (socket space); the last point tucks under the fur in front of the ear. */
  arm: [
    [0.0164, 0.0042, 0.0005],
    [0.0158, 0.0049, -0.0060],
    [0.0150, 0.0052, -0.0120],
    [0.0136, 0.0052, -0.0160],
  ] as ReadonlyArray<readonly [number, number, number]>,
  frameColor: 0xc9a050,
  lensColor: 0x0a0c11,
} as const;

type V3 = [number, number, number];

/**
 * A pair of wrap shades (P6-010): the sunglasses' numbers, plus what the gold aviators change. `drop` makes the lens a
 * teardrop (its edge reaches `drop` times the radius further toward the lower outer corner, so the rim follows the outline
 * as a tube instead of a torus); `browBar` adds the aviator's straight top bar over the arched bridge (socket space y, z of
 * its middle); `lensLow` shades the lens from `lensColor` at the top to this colour at the bottom (gradient tint).
 */
export interface ShadesStyle {
  R: number;
  dome: number;
  thick: number;
  yaw: number;
  pitch: number;
  centre: readonly [number, number, number];
  rim: number;
  wire: number;
  gap: number;
  bridgeAt: number;
  hingeAt: number;
  crest: readonly [number, number];
  arm: ReadonlyArray<readonly [number, number, number]>;
  frameColor: number;
  lensColor: number;
  drop?: number;
  browBar?: { at: number; mid: readonly [number, number] };
  lensLow?: number;
  /** Mesh and material name (shader cache key). */
  name?: string;
}

/**
 * Gold aviators (P6-010, items.json aviators_gold, icon_aviators_gold): the sunglasses' wrap shades rebuilt as aviators.
 * Flat lenses (no dome) in a teardrop outline, a brighter and thicker gold wire, and the straight brow bar over the arched
 * bridge. P7-002: a deeper teardrop and the icon's mirrored gradient, teal at the top to a hot orange at the bottom. The
 * clearance rules are the same (cosmeticsCh5.test.ts checks them with the sunglasses' own checks).
 */
export const AVIATORS: ShadesStyle = {
  ...SUNGLASSES,
  dome: 0,
  thick: 0.0005,
  rim: 0.00068,
  wire: 0.00055,
  drop: 0.5,
  browBar: { at: (98 * Math.PI) / 180, mid: [0.0101, 0.0096] },
  frameColor: 0xe0b44a,
  lensColor: 0x0b4a52,
  lensLow: 0xc24a1a,
  name: 'aviators',
};

/** Lens frame for a side (+1 left, -1 right): normal N, in-plane horizontal U (pointing out and back), V up. */
export function lensFrame(side: 1 | -1, g: ShadesStyle = SUNGLASSES): { C: V3; N: V3; U: V3; V: V3 } {
  const { yaw, pitch, centre } = g;
  const N: V3 = [side * Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const U: V3 = [side * Math.cos(yaw), 0, -Math.sin(yaw)];
  // V = N x U or U x N, whichever points up.
  let V: V3 = [N[1] * U[2] - N[2] * U[1], N[2] * U[0] - N[0] * U[2], N[0] * U[1] - N[1] * U[0]];
  if (V[1] < 0) V = [-V[0], -V[1], -V[2]];
  return { C: [side * centre[0], centre[1], centre[2]], N, U, V };
}

/** The lens edge's radius at angle `a` (from U, out and back, toward V, up): round, or a teardrop toward the lower outer corner. */
export function lensEdge(a: number, g: ShadesStyle = SUNGLASSES): number {
  const d = g.drop ?? 0;
  if (!d) return g.R;
  const c = Math.max(0, Math.cos(a + Math.PI / 4));
  // P7-002: the aviator's top runs flatter (a straight brow line), the lower outer corner drops.
  const top = Math.max(0, Math.sin(a));
  return g.R * (1 + d * c * c) * (1 - 0.14 * top * top);
}

/** A point on the lens plane: angle `a` from U toward V, at `r` (0..1) of the edge radius, `out` along the normal. */
function onLens(f: ReturnType<typeof lensFrame>, a: number, r: number, out: number, g: ShadesStyle = SUNGLASSES): V3 {
  const R = lensEdge(a, g);
  const c = Math.cos(a) * r * R;
  const s = Math.sin(a) * r * R;
  return [0, 1, 2].map((k) => f.C[k]! + f.U[k]! * c + f.V[k]! * s + f.N[k]! * out) as V3;
}

interface Piece {
  geo: THREE.BufferGeometry;
  color: THREE.Color;
  lens: number;
  /** Catch light per vertex (lens only). */
  glint?: (i: number) => number;
  /** Per vertex colour instead of `color` (the aviators' gradient lens). */
  tint?: (i: number) => THREE.Color;
}

/** Lens front (dome, facing out) or back (shallow, facing the head) as a ring grid. Returns geometry and a glint fn. */
function lensFace(side: 1 | -1, front: boolean, g: ShadesStyle = SUNGLASSES): { geo: THREE.BufferGeometry; glint: (i: number) => number; height: (i: number) => number } {
  const f = lensFrame(side, g);
  const RINGS = 8;
  const SEG = 36;
  const pos: number[] = [];
  const glints: number[] = [];
  const heights: number[] = [];
  const dome = front ? g.dome : g.dome * 0.3;
  const base = front ? 0 : -g.thick;
  for (let ri = 0; ri <= RINGS; ri++) {
    const r = ri / RINGS;
    for (let si = 0; si < SEG; si++) {
      const a = (si / SEG) * Math.PI * 2;
      const p = onLens(f, a, r, base + dome * (1 - r * r), g);
      pos.push(...p);
      heights.push(Math.sin(a) * r * (lensEdge(a, g) / g.R));
      // Lens space (x out and back along U, y up): a soft oval catch light high on the outer half, and a faint thin
      // streak below it, like a window reflected in dark glass.
      const lx = Math.cos(a) * r;
      const ly = Math.sin(a) * r;
      const spot = Math.exp(-((lx - 0.3) ** 2 / 0.05 + (ly - 0.42) ** 2 / 0.03));
      const streak = Math.exp(-(((lx + ly * 0.9 - 0.05) ** 2) / 0.006)) * Math.max(0, 1 - r * 1.15) * 0.35;
      glints.push(front ? Math.min(1, spot + streak) : 0);
    }
  }
  const idx: number[] = [];
  // Winding: the face must point along +N (front) or -N (back). Triangle (a, b, c) below has the normal
  // tangent x radial = V x U at angle 0, so it faces -(U x V).
  const cross = [f.U[1] * f.V[2] - f.U[2] * f.V[1], f.U[2] * f.V[0] - f.U[0] * f.V[2], f.U[0] * f.V[1] - f.U[1] * f.V[0]];
  const along = cross[0]! * f.N[0] + cross[1]! * f.N[1] + cross[2]! * f.N[2];
  const flip = (along > 0) === front;
  for (let ri = 0; ri < RINGS; ri++) {
    for (let si = 0; si < SEG; si++) {
      const a = ri * SEG + si;
      const b = ri * SEG + ((si + 1) % SEG);
      const c = (ri + 1) * SEG + si;
      const d = (ri + 1) * SEG + ((si + 1) % SEG);
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, glint: (i) => glints[i] ?? 0, height: (i) => heights[i] ?? 0 };
}

/** The gold wire round a lens, sitting on its edge (a torus on a round lens, a closed tube along a teardrop's outline). */
function rimRing(side: 1 | -1, s: ShadesStyle = SUNGLASSES): THREE.BufferGeometry {
  const f = lensFrame(side, s);
  if (s.drop) {
    const pts: THREE.Vector3[] = [];
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = (lensEdge(a, s) + s.rim * 0.25) / lensEdge(a, s);
      pts.push(new THREE.Vector3(...onLens(f, a, r, -s.thick * 0.4, s)));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'centripetal'), 72, s.rim, 7, true);
  }
  const g = new THREE.TorusGeometry(s.R + s.rim * 0.25, s.rim, 7, 44);
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...f.U), new THREE.Vector3(...f.V), new THREE.Vector3(...f.N));
  m.setPosition(...f.C);
  g.applyMatrix4(m);
  // Centre the wire between the lens faces.
  g.translate(...(f.N.map((x) => x * -s.thick * 0.4) as V3));
  return g;
}

function wireAlong(points: V3[], segments: number, wire: number = SUNGLASSES.wire): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  return new THREE.TubeGeometry(curve, segments, wire, 6, false);
}

/** Bridge: from the upper inner edge of the left rim, over the snout, to the right rim. */
function bridgeWire(s: ShadesStyle = SUNGLASSES): THREE.BufferGeometry {
  const a = s.bridgeAt;
  const L = onLens(lensFrame(1, s), a, 1, 0, s);
  const Rr = onLens(lensFrame(-1, s), a, 1, 0, s);
  const [cy, cz] = s.crest;
  const shoulder = (k: 1 | -1): V3 => [k * 0.55 * L[0], cy - 0.0012, (cz + L[2]) / 2];
  return wireAlong([L, shoulder(1), [0, cy, cz], shoulder(-1), Rr], 40, s.wire);
}

/** P6-010: the aviators' brow bar: from the top of each rim, nearly straight across over the arched bridge. */
function browBarWire(s: ShadesStyle): THREE.BufferGeometry | null {
  const b = s.browBar;
  if (!b) return null;
  const L = onLens(lensFrame(1, s), b.at, 1, -s.thick * 0.4, s);
  const Rr = onLens(lensFrame(-1, s), b.at, 1, -s.thick * 0.4, s);
  const [my, mz] = b.mid;
  const shoulder = (k: 1 | -1, p: V3): V3 => [k * 0.5 * Math.abs(p[0]), (p[1] + my) / 2 + 0.0004, (p[2] + mz) / 2 + 0.0006];
  return wireAlong([L, shoulder(1, L), [0, my, mz], shoulder(-1, Rr), Rr], 40, s.wire);
}

function armWire(side: 1 | -1, s: ShadesStyle = SUNGLASSES): THREE.BufferGeometry {
  const hinge = onLens(lensFrame(side, s), s.hingeAt, 1, -s.thick * 0.4, s);
  const pts: V3[] = [hinge, ...s.arm.map((p) => [side * p[0], p[1], p[2]] as V3)];
  return wireAlong(pts, 30, s.wire);
}

/** Small round hinge knuckle where each arm meets its rim (reads as a real frame joint). */
function hingeBead(side: 1 | -1, s: ShadesStyle = SUNGLASSES): THREE.BufferGeometry {
  const p = onLens(lensFrame(side, s), s.hingeAt, 1, -s.thick * 0.4, s);
  const g = new THREE.SphereGeometry(s.rim * 1.6, 8, 6);
  g.translate(...p);
  return g;
}

/**
 * All pieces of a pair of shades, before merging (exported for the clearance tests). Per side: lens front, lens back, rim,
 * arm, hinge; then the bridge (and the aviators' brow bar last).
 */
export function sunglassesPieces(s: ShadesStyle = SUNGLASSES): Piece[] {
  const gold = new THREE.Color(s.frameColor);
  const glass = new THREE.Color(s.lensColor);
  const low = s.lensLow !== undefined ? new THREE.Color(s.lensLow) : null;
  // Gradient tint: the lens colour over the top half, easing to `lensLow` at the bottom edge.
  const shade = (h: (i: number) => number) => (i: number): THREE.Color => glass.clone().lerp(low!, Math.min(1, Math.max(0, (0.25 - h(i)) / 1.15)) ** 1.3);
  const pieces: Piece[] = [];
  for (const side of [1, -1] as const) {
    const front = lensFace(side, true, s);
    const back = lensFace(side, false, s);
    pieces.push({ geo: front.geo, color: glass, lens: 1, glint: front.glint, ...(low ? { tint: shade(front.height) } : {}) });
    pieces.push({ geo: back.geo, color: glass, lens: 1, ...(low ? { tint: shade(back.height) } : {}) });
    pieces.push({ geo: rimRing(side, s), color: gold, lens: 0 });
    pieces.push({ geo: armWire(side, s), color: gold, lens: 0 });
    pieces.push({ geo: hingeBead(side, s), color: gold, lens: 0 });
  }
  pieces.push({ geo: bridgeWire(s), color: gold, lens: 0 });
  const bar = browBarWire(s);
  if (bar) pieces.push({ geo: bar, color: gold, lens: 0 });
  return pieces;
}

/** Glossy lenses, satin gold frame and the painted catch light, all in one material keyed by vertex attributes. */
function sunglassesMaterial(key = 'rat_sunglasses_v1'): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75 });
  mat.onBeforeCompile = (shader): void => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sgLens;\nattribute float sgGlint;\nvarying float vSgLens;\nvarying float vSgGlint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSgLens = sgLens;\nvSgGlint = sgGlint;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSgLens;\nvarying float vSgGlint;')
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.06, vSgLens);\nmetalnessFactor = mix(metalnessFactor, 0.25, vSgLens);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        [
          '#include <emissivemap_fragment>',
          // Painted catch light plus a faint cool sheen toward grazing angles: dark glass, never a flat black disc.
          'float sgFres = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);',
          'totalEmissiveRadiance += vSgLens * (vec3(0.62, 0.66, 0.72) * vSgGlint * 0.5 + vec3(0.10, 0.13, 0.17) * sgFres);',
          // The thin gold wire keeps a little warmth on its unlit side, so the frame never drops out of a dim room.
          'totalEmissiveRadiance += (1.0 - vSgLens) * diffuseColor.rgb * 0.12;',
        ].join('\n'),
      );
  };
  mat.customProgramCacheKey = (): string => key;
  return mat;
}

/** Sunglasses for the `eyes` socket: one merged mesh (one draw call). */
export function makeSunglasses(): Cosmetic {
  return makeShades(SUNGLASSES, 'sunglasses');
}

/** P6-010: the gold aviators for the `eyes` socket (items.json aviators_gold): one merged mesh, as the sunglasses. */
export function makeAviators(): Cosmetic {
  return makeShades(AVIATORS, 'aviatorsGold');
}

function makeShades(s: ShadesStyle, name: string): Cosmetic {
  const g = new THREE.Group();
  g.name = `cosmetic:${name}`;
  const pieces = sunglassesPieces(s);
  for (const p of pieces) {
    const geo = p.geo;
    geo.deleteAttribute('uv');
    const n = geo.getAttribute('position').count;
    const cc = new Float32Array(n * 3);
    const lens = new Float32Array(n).fill(p.lens);
    const glint = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const c = p.tint ? p.tint(i) : p.color;
      cc.set([c.r, c.g, c.b], i * 3);
      glint[i] = p.glint ? p.glint(i) : 0;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    geo.setAttribute('sgLens', new THREE.BufferAttribute(lens, 1));
    geo.setAttribute('sgGlint', new THREE.BufferAttribute(glint, 1));
  }
  const merged = mergeGeometries(pieces.map((p) => p.geo)) as THREE.BufferGeometry;
  for (const p of pieces) p.geo.dispose();
  const mat = sunglassesMaterial(s === SUNGLASSES ? 'rat_sunglasses_v1' : `rat_${s.name ?? name}_v1`);
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = true;
  mesh.name = s === SUNGLASSES ? 'sunglasses' : name;
  g.add(mesh);
  return { object: g, dispose: () => [mat, merged].forEach((d) => d.dispose()) };
}
