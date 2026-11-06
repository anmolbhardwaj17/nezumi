import * as THREE from 'three';

/**
 * The giant sign's two letters (decisions 2026-11-04 art call 1: code built tube geometry, not a texture). Each glyph is its strokes on a
 * unit square seen from the front: u 0 at the reader's left, v 0 at the bottom. A stroke is a polyline; its corners are rounded the way a
 * glass bender rounds them. The word stands in `src/data/signage/words.json`.
 *
 *   黒  里 over 灬: the box with its middle bar, the stem through it, the two bars under it, the four dots (11 strokes).
 *   沢  氵 beside 尺 (7 strokes).
 */
export type Stroke = ReadonlyArray<readonly [number, number]>;

export const GLYPHS = {
  kuro: [
    // 里: the box (left side; top and right side; middle bar; stem; bottom bar), the two long bars.
    [[0.2, 0.96], [0.2, 0.56]],
    [[0.2, 0.96], [0.8, 0.96], [0.8, 0.56]],
    [[0.2, 0.76], [0.8, 0.76]],
    [[0.5, 0.96], [0.5, 0.3]],
    [[0.2, 0.56], [0.8, 0.56]],
    [[0.24, 0.43], [0.76, 0.43]],
    [[0.07, 0.3], [0.93, 0.3]],
    // 灬: the four dots.
    [[0.17, 0.17], [0.09, 0.04]],
    [[0.37, 0.17], [0.33, 0.04]],
    [[0.61, 0.17], [0.67, 0.04]],
    [[0.82, 0.17], [0.93, 0.04]],
  ],
  sawa: [
    // 氵: three strokes down the left.
    [[0.08, 0.93], [0.2, 0.82]],
    [[0.03, 0.68], [0.15, 0.57]],
    [[0.05, 0.08], [0.22, 0.38]],
    // 尺: the top and its right side; the bar; the long sweep to the left; the sweep to the right.
    [[0.36, 0.94], [0.92, 0.94], [0.92, 0.64]],
    [[0.36, 0.64], [0.92, 0.64]],
    [[0.36, 0.94], [0.36, 0.5], [0.31, 0.26], [0.2, 0.04]],
    [[0.57, 0.64], [0.68, 0.36], [0.96, 0.05]],
  ],
} as const satisfies Record<string, readonly Stroke[]>;

export type GlyphId = keyof typeof GLYPHS;

/** Stroke counts, for the tests: a stroke lost here is a wrong kanji on a 4 m sign. */
export const GLYPH_STROKES: Record<GlyphId, number> = { kuro: 11, sawa: 7 };

/** A corner's fillet (share of the shorter side, at most this many m in world). */
const BEND = 0.09;

/** The polyline with its inner corners rounded: each corner becomes a short arc of `n` points (u, v, world scale s). */
export function roundedStroke(s: Stroke, scale: number, n = 4): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const r = BEND / scale;
  for (let i = 0; i < s.length; i++) {
    const p = s[i] as readonly [number, number];
    const a = s[i - 1];
    const b = s[i + 1];
    if (!a || !b) {
      out.push([p[0], p[1]]);
      continue;
    }
    const la = Math.hypot(p[0] - a[0], p[1] - a[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const d = Math.min(r, la * 0.45, lb * 0.45);
    const from: [number, number] = [p[0] + ((a[0] - p[0]) / la) * d, p[1] + ((a[1] - p[1]) / la) * d];
    const to: [number, number] = [p[0] + ((b[0] - p[0]) / lb) * d, p[1] + ((b[1] - p[1]) / lb) * d];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const q = 1 - t;
      out.push([q * q * from[0] + 2 * q * t * p[0] + t * t * to[0], q * q * from[1] + 2 * q * t * p[1] + t * t * to[1]]);
    }
  }
  return out;
}

export interface TubeSpec {
  /** Panel size (m) and how far proud of its face the tube's axis stands. */
  size: number;
  proud: number;
  radius: number;
}

/**
 * The letter's tubes as one geometry in the panel's frame: y up from the panel's foot, z along it (the reader's right), x out of its face
 * toward -x (the sign faces west). Round ends; each stroke a separate run of glass.
 */
export function buildGlyphTubes(id: GlyphId, o: TubeSpec): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const RADIAL = 8;
  const map = (u: number, v: number): THREE.Vector3 => new THREE.Vector3(-o.proud, v * o.size, u * o.size);
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const out = new THREE.Vector3(-1, 0, 0);
  for (const s of GLYPHS[id] as readonly Stroke[]) {
    const pts = roundedStroke(s, o.size).map(([u, v]) => map(u, v));
    const ring0 = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i] as THREE.Vector3;
      const prev = pts[i - 1] ?? p;
      const next = pts[i + 1] ?? p;
      tan.copy(next).sub(prev).normalize();
      side.copy(tan).cross(out).normalize();
      up.copy(side).cross(tan).normalize();
      for (let k = 0; k < RADIAL; k++) {
        const a = (k / RADIAL) * Math.PI * 2;
        const nx = side.x * Math.cos(a) + up.x * Math.sin(a);
        const ny = side.y * Math.cos(a) + up.y * Math.sin(a);
        const nz = side.z * Math.cos(a) + up.z * Math.sin(a);
        pos.push(p.x + nx * o.radius, p.y + ny * o.radius, p.z + nz * o.radius);
        nor.push(nx, ny, nz);
      }
    }
    for (let i = 0; i + 1 < pts.length; i++) {
      for (let k = 0; k < RADIAL; k++) {
        const a = ring0 + i * RADIAL + k;
        const b = ring0 + i * RADIAL + ((k + 1) % RADIAL);
        const c = a + RADIAL;
        const d = b + RADIAL;
        idx.push(a, d, b, a, c, d);
      }
    }
    // The glass closed at each end: a dome of two more rings and a tip.
    for (const [ring, tip, flip] of [[ring0, pts[0] as THREE.Vector3, true], [ring0 + (pts.length - 1) * RADIAL, pts[pts.length - 1] as THREE.Vector3, false]] as const) {
      // The ring's own frame (along the stroke), so the dome's points line up with it; the dome grows out past the end.
      const nb = pts[flip ? 1 : pts.length - 2] as THREE.Vector3;
      if (flip) tan.copy(nb).sub(tip).normalize();
      else tan.copy(tip).sub(nb).normalize();
      side.copy(tan).cross(out).normalize();
      up.copy(side).cross(tan).normalize();
      const away = flip ? -1 : 1;
      const dome = pos.length / 3;
      const c45 = Math.SQRT1_2;
      for (let k = 0; k < RADIAL; k++) {
        const a = (k / RADIAL) * Math.PI * 2;
        const ox = (side.x * Math.cos(a) + up.x * Math.sin(a)) * c45 + tan.x * away * c45;
        const oy = (side.y * Math.cos(a) + up.y * Math.sin(a)) * c45 + tan.y * away * c45;
        const oz = (side.z * Math.cos(a) + up.z * Math.sin(a)) * c45 + tan.z * away * c45;
        pos.push(tip.x + ox * o.radius, tip.y + oy * o.radius, tip.z + oz * o.radius);
        nor.push(ox, oy, oz);
      }
      const c = pos.length / 3;
      pos.push(tip.x + tan.x * away * o.radius, tip.y + tan.y * away * o.radius, tip.z + tan.z * away * o.radius);
      nor.push(tan.x * away, tan.y * away, tan.z * away);
      for (let k = 0; k < RADIAL; k++) {
        const a0 = ring + k;
        const b0 = ring + ((k + 1) % RADIAL);
        const a1 = dome + k;
        const b1 = dome + ((k + 1) % RADIAL);
        if (flip) idx.push(a0, b0, b1, a0, b1, a1, a1, b1, c);
        else idx.push(a0, b1, b0, a0, a1, b1, a1, c, b1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** The glass standoffs: where each stroke is held off the panel, every `step` m along it (u, v). */
export function standoffs(id: GlyphId, size: number, step = 0.9): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const s of GLYPHS[id] as readonly Stroke[]) {
    let left = step * 0.3;
    for (let i = 0; i + 1 < s.length; i++) {
      const a = s[i] as readonly [number, number];
      const b = s[i + 1] as readonly [number, number];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) * size;
      let d = left;
      while (d < len) {
        const t = d / len;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        d += step;
      }
      left = d - len;
    }
  }
  return out;
}
