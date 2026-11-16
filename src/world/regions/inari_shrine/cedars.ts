import * as THREE from 'three';
import { hashNoise } from '../../prefabs/parts';
import { cedarRow, h01, HILL_Y, SHINBOKU } from './dressing';

/**
 * P7-312 the shrine's cedar grove (sugi), rebuilt (Anmol 2026-11-15: "I don't know if those are trees"). Pure geometry and
 * a small procedural texture atlas; index.ts makes the meshes. Render only: nothing here is a collider, a bake target or an
 * occluder, so the bake and the routes never see it.
 *
 * - Trunks: round, tapered, leaning a little, with a buttressed root flare and moss at the foot, cedar bark
 *   (`tex_bark_cedar`) with its grain running up the trunk at the texture's own scale (u round the girth, v up).
 * - Crowns: whorls of drooping branch sprays (alpha cards cut from the atlas's spray, bending down to their tips, a
 *   flat card and a crossing card per branch on the near trees) round a dark core, so a crown reads as layered foliage with
 *   a ragged edge, not stacked cones.
 * - The far forest ring on the sky line: crossed cards of a ragged cedar silhouette from the atlas.
 *
 * Everything draws unlit and without the fog (P7-176: lit and fogged, tall trees went pale flat blue); the light is
 * written into the vertex colours here (`GroveLight`: the sky, the moon, the precinct's lanterns' warm glow on the near
 * side, contact shade at the foot), then veiled toward the haze by distance, so near trees read round and lit and far
 * ones fade into the mist as silhouettes.
 *
 * x runs west to east, z south to north, y up (y 0 the precinct; the hill beyond the fences lies at `HILL_Y`).
 */

export interface Cedar {
  x: number;
  /** The foot (just under the hill's soil). */
  y: number;
  z: number;
  /** Trunk radius at breast height (m). */
  r: number;
  /** Total height (m). */
  h: number;
  /** Height over the foot where the live crown starts. */
  crown0: number;
  /** The widest branch reach (m), at the crown's foot. */
  crownR: number;
  /** Lean (radians) toward +x and +z. */
  lean: readonly [number, number];
  seed: number;
  /** The first row and the sacred cedars: finer trunks, two cards a branch, crowns casting shadows. */
  near: boolean;
}

/** The first row round the precinct beyond the fences: x, z, trunk radius (P4-022 placement). */
const FIRST_ROW: ReadonlyArray<readonly [number, number, number]> = [
  [5.0, -1.2, 0.36], [8.6, -1.8, 0.42], [12.4, -1.1, 0.34], [16.2, -2.0, 0.45], [20.0, -1.3, 0.38], [24.0, -1.8, 0.44], [28.0, -1.0, 0.36],
  [31.0, 1.8, 0.48], [31.5, 5.6, 0.42], [31.2, 8.9, 0.46],
  [6.0, 11.4, 0.4], [10.6, 11.0, 0.36], [14.4, 11.6, 0.44], [23.6, 11.2, 0.42], [27.4, 11.8, 0.38],
];

/** Every cedar of the grove: the first row, the second row (`cedarRow`) and the two sacred cedars by the steps. */
export function groveCedars(): Cedar[] {
  const out: Cedar[] = [];
  const foot = HILL_Y - 0.06;
  for (const [i, [x, z, r]] of FIRST_ROW.entries()) {
    out.push({
      x, y: foot, z, r,
      h: 17 + h01(i, 31) * 6,
      crown0: 4.2 + h01(i, 32) * 2.0,
      crownR: 1.75 + h01(i, 33) * 0.7,
      lean: [(h01(i, 34) - 0.5) * 0.08, (h01(i, 35) - 0.5) * 0.08],
      seed: i + 1,
      near: true,
    });
  }
  for (const [i, t] of cedarRow().entries()) {
    out.push({
      x: t.x, y: foot, z: t.z, r: 0.34 * t.s,
      h: (15 + h01(i, 41) * 5) * t.s,
      crown0: (4.6 + h01(i, 42) * 1.8) * t.s,
      crownR: (1.6 + h01(i, 43) * 0.6) * t.s,
      lean: [(h01(i, 44) - 0.5) * 0.1, (h01(i, 45) - 0.5) * 0.1],
      seed: i + 40,
      near: false,
    });
  }
  for (const [i, s] of SHINBOKU.entries()) {
    // The sacred cedars: the oldest and broadest, the crown high over the steps.
    out.push({ x: s.x, y: foot, z: s.z, r: s.r, h: 24 + i * 1.5, crown0: 6.0 + i * 0.5, crownR: 2.5, lean: [0.02 - i * 0.03, i ? 0.035 : -0.035], seed: 90 + i, near: true });
  }
  return out;
}

// ---- Light ---------------------------------------------------------------------------------------------------------------

/** What lights the grove (all linear colours): written into the vertex colours, since the trees draw unlit. */
export interface GroveLight {
  /** The sky's ambient from above and the ground's from below. */
  sky: THREE.Color;
  ground: THREE.Color;
  /** The key (the moon, or the low sun at dusk) and the direction toward it. */
  key: THREE.Color;
  keyDir: THREE.Vector3;
  /** The precinct's lanterns: warm glows on the near sides (`k` the strength at 1 m). */
  lamps: ReadonlyArray<{ pos: THREE.Vector3; color: THREE.Color; k: number }>;
  /** The haze far trees are veiled toward (the fog's job, done once here). */
  haze: THREE.Color;
}

/** The trunks' veil target over the haze (the bark map is about this much darker than white, linear). */
export const BARK_VEIL = 7;

/**
 * How far a point is veiled toward the haze (0 to `max`): by its distance from the precinct's middle line (x 5 to 21, z 5),
 * and more the higher it stands (the fog thickens up the hill's crowns).
 */
export function veilOf(x: number, y: number, z: number, max = 0.66): number {
  const cx = Math.min(21, Math.max(5, x));
  const d = Math.hypot(x - cx, z - 5) + Math.max(0, y - 4) * 0.3;
  return Math.min(max, Math.max(0.03, (d - 4.5) / 24));
}

const _l = new THREE.Vector3();
/** The light falling on a point with normal `n` (linear rgb into `out`): sky, key times `keyOcc`, the lamps' glow. */
function lightAt(L: GroveLight, p: THREE.Vector3, n: THREE.Vector3, keyOcc: number, lampK: number, out: THREE.Color): THREE.Color {
  const up = 0.5 + 0.5 * n.y;
  out.setRGB(L.sky.r * up + L.ground.r * (1 - up), L.sky.g * up + L.ground.g * (1 - up), L.sky.b * up + L.ground.b * (1 - up));
  const kd = Math.max(0, n.dot(L.keyDir)) * keyOcc;
  out.r += L.key.r * kd;
  out.g += L.key.g * kd;
  out.b += L.key.b * kd;
  if (lampK > 0) {
    for (const m of L.lamps) {
      _l.subVectors(m.pos, p);
      const d2 = _l.lengthSq();
      const w = (Math.max(0, n.dot(_l.normalize())) * m.k * lampK) / (1 + d2);
      out.r += m.color.r * w;
      out.g += m.color.g * w;
      out.b += m.color.b * w;
    }
  }
  return out;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- Trunks --------------------------------------------------------------------------------------------------------------

/** The trunk's centre at height `y` over the foot (its lean and a slow bend). */
export function trunkCentre(t: Cedar, y: number): [number, number] {
  const bend = 0.09 * Math.sin(y * 0.33 + t.seed) * Math.min(1, y / 3);
  return [t.x + Math.sin(t.lean[0]) * y + bend, t.z + Math.sin(t.lean[1]) * y + 0.6 * bend * Math.cos(t.seed)];
}

/** The trunk's radius at height `y` round angle `a`: a taper to the top, a buttressed root flare, small bumps. */
export function trunkRadius(t: Cedar, y: number, a: number): number {
  const taper = t.r * (1.06 - 0.92 * Math.pow(Math.min(1, y / t.h), 1.15));
  const lobe = 0.2 + 0.8 * Math.pow(Math.max(0, Math.cos(5 * a + t.seed * 1.7)), 2);
  const flare = t.r * 1.05 * Math.exp(-y / 0.3) * lobe;
  const bump = 1 + 0.035 * hashNoise(Math.cos(a) * 2.1, y * 1.4, Math.sin(a) * 2.1, t.seed);
  return Math.max(0.02, (taper + flare) * bump);
}

/** The ring heights up a trunk (dense at the flare, sparse up the bole). */
function trunkRings(t: Cedar): number[] {
  const ys = [0, 0.05, 0.13, 0.25, 0.42, 0.65, 0.95, 1.4];
  for (let y = 2.1; y < t.h - 0.8; y += t.near ? 1.4 : 2.2) ys.push(y);
  ys.push(t.h - 0.4, t.h);
  return ys;
}

/**
 * The trunks as one geometry (positions, normals, uv, colours): rings of `seg` sides with a seam column for the bark's uv,
 * lit into the vertex colours by `light` (multiplied by the bark map), moss green at the foot, veiled by distance.
 */
export function trunkGeometry(trees: readonly Cedar[], tile: number, light: GroveLight): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  // The bark's tint under the light: its red pulled toward a grey brown (at night the bark is not orange).
  // The map is a strong red (about 0.3, 0.09, 0.05 linear): green and blue lifted so the lit bark is a dark grey brown.
  const tint = [0.6, 1.15, 0.9] as const;
  const moss = [0.32, 0.62, 0.3] as const;
  const hazeBark = light.haze.clone().multiplyScalar(BARK_VEIL);
  for (const t of trees) {
    const seg = t.near ? 16 : 9;
    const rings = trunkRings(t);
    const base = pos.length / 3;
    const girth = 2 * Math.PI * t.r;
    for (const [ri, y] of rings.entries()) {
      const [cx, cz] = trunkCentre(t, y);
      const y2 = rings[Math.min(rings.length - 1, ri + 1)] ?? y;
      const y1 = rings[Math.max(0, ri - 1)] ?? y;
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2;
        const r = trunkRadius(t, y, a);
        // The slope of the profile (for the normal): the radius change over the neighbouring rings.
        const dr = y2 > y1 ? (trunkRadius(t, y2, a) - trunkRadius(t, y1, a)) / (y2 - y1) : 0;
        p.set(cx + Math.cos(a) * r, t.y + y, cz + Math.sin(a) * r);
        n.set(Math.cos(a), -dr, Math.sin(a)).normalize();
        pos.push(p.x, p.y, p.z);
        nrm.push(n.x, n.y, n.z);
        uv.push(((s / seg) * girth) / tile, (y + t.seed * 0.37) / tile);
        // Light: the crown shades the bole under it from the moon; contact shade at the foot; the lamps' glow only on the
        // lower trunk (the precinct's lanterns are low).
        const occ = 0.35 + 0.65 * smooth(t.crown0 * 0.6, t.crown0 + 2, y) * 0.7;
        lightAt(light, p, n, occ, t.near ? 1 - smooth(1.5, 6, y) * 0.8 : 0.3, c);
        const ao = 0.3 + 0.7 * smooth(0, 1.1, y);
        // P7-315: long bark strips (sugi bark peels in vertical ribbons): a slow light and dark streak round the girth that
        // wanders up the bole, so a lit trunk is not one even column.
        const strip = 0.66 + 0.68 * (0.5 + 0.5 * hashNoise(Math.cos(a) * 2.6, y * 0.12, Math.sin(a) * 2.6, t.seed + 11));
        let r0 = c.r * ao * tint[0] * strip;
        let g0 = c.g * ao * tint[1] * strip;
        let b0 = c.b * ao * tint[2] * strip;
        // Moss on the root flare and the foot, most on the north side (the shade).
        const m = (1 - smooth(0.1, 0.85 + 0.3 * h01(t.seed, s), y)) * (0.45 + 0.55 * Math.max(0, Math.sin(a))) * 0.85;
        r0 += (c.r * ao * moss[0] - r0) * m;
        g0 += (c.g * ao * moss[1] - g0) * m;
        b0 += (c.b * ao * moss[2] - b0) * m;
        const f = veilOf(p.x, p.y, p.z);
        col.push(r0 + (hazeBark.r - r0) * f, g0 + (hazeBark.g - g0) * f, b0 + (hazeBark.b - b0) * f);
      }
    }
    for (let ri = 0; ri < rings.length - 1; ri++) {
      for (let s = 0; s < seg; s++) {
        const a = base + ri * (seg + 1) + s;
        const b = a + seg + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** P7-315 the moon's rim on the trunks (render only): colour (sRGB hex), strength, falloff power, fade with distance. */
export const TRUNK_RIM = { color: 0xb4c6e6, k: 0.2, pow: 2.0, near: 7, far: 34 } as const;

/**
 * P7-315: a faint moonlit rim on the unlit bark (the trunks read as dark matte columns otherwise): a fresnel edge, strongest
 * on the side toward the moon, carrying the bark map's own grain (a grey of the texel), fading with distance (the veiled
 * far trunks keep their silhouettes). Patches `mat` in place.
 */
export function addTrunkRim(mat: THREE.MeshBasicMaterial, keyDir: THREE.Vector3, strength = 1): void {
  const col = new THREE.Color(TRUNK_RIM.color).multiplyScalar(TRUNK_RIM.k * strength);
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (sh, renderer) {
    prev.call(this, sh, renderer);
    sh.uniforms['uRimCol'] = { value: col };
    sh.uniforms['uRimKey'] = { value: keyDir.clone().normalize() };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRimN;\nvarying vec3 vRimP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRimN = normalize(mat3(modelMatrix) * normal);\nvRimP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRimN;\nvarying vec3 vRimP;\nuniform vec3 uRimCol;\nuniform vec3 uRimKey;`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 rn = normalize(vRimN);
  vec3 rv = cameraPosition - vRimP;
  float rd = length(rv);
  float ndv = abs(dot(rn, rv / rd));
  float side = 0.3 + 0.7 * clamp(dot(normalize(vec3(rn.x, 0.0, rn.z) + 1e-4), normalize(vec3(uRimKey.x, 0.0, uRimKey.z) + 1e-4)) * 0.5 + 0.5, 0.0, 1.0);
  float fade = 1.0 - clamp((rd - ${TRUNK_RIM.near.toFixed(1)}) / ${(TRUNK_RIM.far - TRUNK_RIM.near).toFixed(1)}, 0.0, 0.85);
  float rim = pow(1.0 - ndv, ${TRUNK_RIM.pow.toFixed(2)}) * side * fade;
  #ifdef USE_MAP
  float grain = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  #else
  float grain = 0.15;
  #endif
  diffuseColor.rgb += uRimCol * rim * (0.25 + 4.0 * grain);
}`,
      );
  };
  mat.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|ish_trunk_rim`;
  };
  mat.needsUpdate = true;
}

/**
 * P7-321: how a crown or forest card fades as it turns edge on to the camera (|n.v| from `lo`, gone, to `hi`, whole). An
 * alpha tested spray seen within a few degrees of its plane squeezes into long hard edged shards (the faceted blue shapes
 * looking straight up from the rat's eye); faded out, the cards that face the eye carry the crown.
 */
export const CARD_FADE = { lo: 0.1, hi: 0.34 } as const;

/**
 * P7-321: fades the alpha of `mat`'s cards by the angle they are seen at (`CARD_FADE`), from the face's own normal (screen
 * derivatives of the world position: the cards' normals all point up). Patches `mat` in place, chaining any earlier
 * onBeforeCompile and program key.
 */
export function addCardFade(mat: THREE.MeshBasicMaterial): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (sh, renderer) {
    prev.call(this, sh, renderer);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCardP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCardP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCardP;')
      .replace(
        '#include <alphatest_fragment>',
        `{
  vec3 cn = normalize(cross(dFdx(vCardP), dFdy(vCardP)));
  float ce = abs(dot(cn, normalize(cameraPosition - vCardP)));
  diffuseColor.a *= smoothstep(${CARD_FADE.lo.toFixed(3)}, ${CARD_FADE.hi.toFixed(3)}, ce);
}
#include <alphatest_fragment>`,
      );
  };
  mat.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|ish_card_fade`;
  };
  mat.needsUpdate = true;
}

// ---- The atlas ---------------------------------------------------------------------------------------------------------

/**
 * The grove's texture atlas (procedural, grey: the vertex colours carry the hue): a cedar spray (left square), a ragged
 * cedar silhouette for the far ring (a tall strip), a solid patch for the crowns' cores. Rects in pixels: x, y, w, h (row 0
 * is v 0, the bottom).
 */
export const ATLAS = { w: 512, h: 256, spray: [0, 0, 256, 256], tree: [268, 0, 104, 256], solid: [400, 48, 96, 160] } as const;

/** The uv of a point (fx, fy in 0..1) inside an atlas rect. */
export function atlasUv(rect: readonly [number, number, number, number], fx: number, fy: number): [number, number] {
  return [(rect[0] + fx * rect[2]) / ATLAS.w, (rect[1] + fy * rect[3]) / ATLAS.h];
}

/** The atlas's pixels (RGBA, 8 bit), deterministic. */
export function groveAtlasPixels(): Uint8Array {
  const W = ATLAS.w;
  const H = ATLAS.h;
  const lum = new Float32Array(W * H);
  const alpha = new Float32Array(W * H);
  const tip = new Float32Array(W * H);
  const disc = (x: number, y: number, r: number, l: number, tp: number, x0: number, x1: number): void => {
    for (let py = Math.max(0, Math.floor(y - r - 1)); py <= Math.min(H - 1, Math.ceil(y + r + 1)); py++) {
      for (let px = Math.max(x0, Math.floor(x - r - 1)); px <= Math.min(x1 - 1, Math.ceil(x + r + 1)); px++) {
        const d = Math.hypot(px + 0.5 - x, py + 0.5 - y);
        const cover = Math.min(1, Math.max(0, r + 0.5 - d));
        if (cover <= 0) continue;
        const i = py * W + px;
        // Each needle tuft a little rounded: lighter on its top edge.
        const shade = l * (0.86 + 0.14 * Math.max(-1, Math.min(1, (py + 0.5 - y) / Math.max(0.5, r))));
        if (cover >= alpha[i]!) {
          lum[i] = shade;
          tip[i] = tp;
        }
        alpha[i] = Math.max(alpha[i]!, cover);
      }
    }
  };
  // ---- The spray: a main axis along x, alternating branchlets, each a cord of needle tufts with side cords.
  {
    const [x0, , w] = ATLAS.spray;
    const x1 = x0 + w;
    const axisY = (x: number): number => 128 + 7 * Math.sin(x / 55) - (x / 256) * 6;
    const cord = (sx: number, sy: number, ang: number, len: number, r0: number, r1: number, k: number, l0: number): void => {
      const n = Math.max(3, Math.ceil(len / 2.6));
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const curl = 0.18 * t * t * Math.sign(Math.sin(ang));
        const x = sx + Math.cos(ang - curl) * len * t;
        const y = sy + Math.sin(ang - curl) * len * t;
        const jit = 0.75 + 0.5 * h01(k * 31 + j, 7);
        const r = (r0 + (r1 - r0) * t) * jit;
        // P7-315: stop short of the rect's edges (a tuft cut by the edge left a straight line on the card's tip). P7-321: by
        // the tuft's radius too (a 6 px tuft 5 px from the edge was still cut flat).
        if (x + r > x1 - 2 || y - r < 2 || y + r > ATLAS.h - 2) break;
        disc(x, y, r, l0 + 0.32 * t + 0.1 * (h01(k * 17 + j, 9) - 0.5), t, x0, x1);
      }
    };
    // The axis.
    for (let x = 4; x < 246; x += 2) disc(x + x0, axisY(x), 2.6 - (x / 256) * 1.4, 0.42, 0, x0, x1);
    let k = 0;
    for (let x = 14; x < 236; x += 15 + 4 * h01(k, 3), k++) {
      const side = k % 2 === 0 ? 1 : -1;
      const u = x / 240;
      // The spray's outline: widest a third along, narrowing to a tufted tip.
      const env = Math.sin(Math.PI * Math.min(1, Math.pow(u, 0.75) * 1.02)) * 0.85 + 0.15;
      const len = (34 + 46 * env) * (0.85 + 0.3 * h01(k, 5));
      const ang = side * (0.75 + 0.3 * h01(k, 6)) - 0.12 * side * u;
      const sx = x0 + x;
      const sy = axisY(x);
      cord(sx, sy, ang, len, 5.0, 3.0, k, 0.5);
      // Two side cords off each branchlet, angled further out.
      for (let m = 0; m < 2; m++) {
        const tt = 0.35 + m * 0.3;
        const bx = sx + Math.cos(ang) * len * tt;
        const by = sy + Math.sin(ang) * len * tt;
        cord(bx, by, ang + side * (0.55 + 0.2 * h01(k * 3 + m, 8)), len * (0.42 - m * 0.1), 4.0, 2.4, k * 7 + m + 100, 0.58);
      }
    }
    // The tip: a tuft of short cords.
    for (let m = 0; m < 3; m++) cord(x0 + 236, axisY(236), (m - 1) * 0.45, 12, 4, 2.6, 300 + m, 0.62);
  }
  // ---- The far silhouette: a narrow cone of drooping tiers on a thin trunk (bottom up). P7-315: every tier is a branch
  // of needle tufts (discs, like the spray) drooping out from the trunk on each side, tufts hanging under it, so the outline
  // is lumpy all round (the old filled rows read as hard flat polygons from under the canopy).
  {
    const [x0, , w] = ATLAS.tree;
    const cx = x0 + w / 2;
    const lo = x0 + 3;
    const hi = x0 + w - 3;
    for (let py = 0; py < 22; py++) for (let px = Math.round(cx - 3); px <= Math.round(cx + 3); px++) {
      alpha[py * W + px] = 1;
      lum[py * W + px] = 0.35;
    }
    const top = 248;
    const foot = 18;
    // The radius a tuft at x may have and stay 2 px inside the rect's usable span.
    const roomAt = (x: number): number => Math.max(0, Math.min(x - lo, hi - x) - 2);
    // The trunk's column of foliage (no sky through the middle), narrowing to the top.
    for (let py = foot; py < top; py += 3) {
      const u = (py - foot) / (top - foot);
      disc(cx + (h01(py, 24) - 0.5) * 3, py, 3 + 11 * Math.pow(1 - u, 1.1), 0.4, 0, lo, hi);
    }
    let ty = foot + 4;
    for (let k = 0; ty < top - 4; k++) {
      const u = (ty - foot) / (top - foot);
      const maxHw = (w / 2 - 9) * Math.pow(1 - u, 0.9) + 3;
      for (const side of [-1, 1]) {
        const sk = side > 0 ? 0 : 1;
        // Sides out of step: each side's branch its own height and reach.
        const by = ty + sk * 4 * h01(k, 25);
        const hw = maxHw * (0.7 + 0.3 * h01(k * 2 + sk, 26));
        const n = Math.max(3, Math.ceil(hw / 2.2));
        const droop = 3 + hw * (0.3 + 0.15 * h01(k * 2 + sk, 27));
        for (let j = 0; j <= n; j++) {
          const t = j / n;
          const x = cx + side * hw * t;
          const y = by + 2 * t - droop * t * t;
          // P7-321: no tuft reaches the rect's edge (`lo`, `hi`): a tuft cut there left a straight vertical edge on the
          // bottom tiers, a hard facet on the forest cards seen from below.
          const r = Math.min(roomAt(x), (5.8 - 2.4 * t) * (1 - u * 0.4) * (0.75 + 0.5 * h01(k * 31 + j, 28 + sk)));
          if (r < 1) continue;
          disc(x, y, r, 0.42 + 0.2 * t, t, lo, hi);
          // Tufts hanging under the branch.
          const hx = x - side * 1.5;
          if (j > 0 && h01(k * 37 + j, 30 + sk) < 0.7) disc(hx, y - 3 - 3.5 * h01(k * 41 + j, 32), Math.min(roomAt(hx), r * 0.8), 0.4 + 0.15 * t, t, lo, hi);
        }
      }
      ty += (8 + 5 * h01(k, 29)) * (1 - u * 0.35);
    }
    // The leader.
    for (let py = top - 6; py < top + 5; py += 2) disc(cx, py, 2.2 - (py - top + 6) * 0.12, 0.5, 1, lo, hi);
  }
  // ---- The solid patch (the cores): mottled, opaque.
  {
    const [x0, y0, w, h] = ATLAS.solid;
    for (let py = y0; py < y0 + h; py++) for (let px = x0; px < x0 + w; px++) {
      const i = py * W + px;
      alpha[i] = 1;
      lum[i] = 0.45 + 0.2 * (hashNoise(px * 0.21, py * 0.21, 0, 3) * 0.5 + 0.5);
    }
  }
  const out = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const l = lum[i]!;
    const t = tip[i]!;
    // Tips a touch yellow green (new growth), the inner needles a touch blue green.
    const r = l * (0.9 + 0.12 * t);
    const gch = l * (1.0 + 0.04 * t);
    const b = l * (0.98 - 0.2 * t);
    out[i * 4] = Math.round(Math.min(1, r) * 255);
    out[i * 4 + 1] = Math.round(Math.min(1, gch) * 255);
    out[i * 4 + 2] = Math.round(Math.min(1, b) * 255);
    out[i * 4 + 3] = Math.round(Math.min(1, alpha[i]!) * 255);
  }
  // Bleed the colour of covered texels into the empty ones next to them (no dark fringe in the mips).
  for (let pass = 0; pass < 4; pass++) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (out[i + 3]! > 0 || out[i]! > 0) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = (ny * W + nx) * 4;
        if (out[j]! > 0) {
          out[i] = out[j]!;
          out[i + 1] = out[j + 1]!;
          out[i + 2] = out[j + 2]!;
          break;
        }
      }
    }
  }
  return out;
}

/** The atlas as a texture (mipmapped, repeat off). The caller disposes it. */
export function groveAtlasTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(groveAtlasPixels(), ATLAS.w, ATLAS.h, THREE.RGBAFormat);
  tex.name = 'ish_grove_atlas';
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ---- Crowns ------------------------------------------------------------------------------------------------------------

/** P7-321 the crowns' cores: sides, radius wobble (fraction), shade against the sprays' inner shade. */
export const CORE = { seg: 10, wobble: 0.35, dark: 0.7 } as const;

/** Linear foliage albedo (the atlas's grey times this): a deep cedar green. */
const LEAF = new THREE.Color().setRGB(0.05, 0.085, 0.05);

/** A geometry under construction (non indexed triangles). */
class Tris {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, ua: [number, number], ub: [number, number], uc: [number, number], ud: [number, number], ca: THREE.Color, cb: THREE.Color, cc: THREE.Color, cd: THREE.Color): void {
    for (const [p, u, k] of [[a, ua, ca], [b, ub, cb], [c, uc, cc], [a, ua, ca], [c, uc, cc], [d, ud, cd]] as const) {
      this.pos.push(p.x, p.y, p.z);
      this.uv.push(u[0], u[1]);
      this.col.push(k.r, k.g, k.b);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    // Upward normals (unlit: only the shadow pass reads them).
    const n = new Float32Array(this.pos.length);
    for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    return g;
  }
}

/** The branch reach at a fraction `u` up the crown (0 its foot, 1 the top): a narrow cone, a little ragged. */
export function branchReach(t: Cedar, u: number, k: number): number {
  return t.crownR * Math.pow(Math.max(0, 1 - u), 0.85) * (0.78 + 0.44 * h01(t.seed * 13 + k, 21)) + 0.28;
}

/**
 * The crowns: per cedar, whorls of branch sprays up from `crown0` (a golden angle turn whorl to whorl), each spray a card
 * bending down to its tip (near trees add a crossing card), round a dark core. Returns the near crowns (they cast the
 * moon's dappled shadow) and the far ones apart.
 */
export function crownGeometry(trees: readonly Cedar[], light: GroveLight): { near: THREE.BufferGeometry; far: THREE.BufferGeometry } {
  const near = new Tris();
  const far = new Tris();
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const lit = new THREE.Color();
  const P = (): THREE.Vector3 => new THREE.Vector3();
  const rows = [0, 0.35, 0.7, 1] as const;
  const at = rows.map(P);
  const cols = rows.map(() => new THREE.Color());
  const ea = rows.map(P);
  const eb = rows.map(P);
  const sprayU = (s: number, v: number): [number, number] => atlasUv(ATLAS.spray, 0.02 + s * 0.96, v);
  const shade = (t: Cedar, p: THREE.Vector3, s: number, out: THREE.Color, n: THREE.Vector3, keyOcc: number, inner: number, lampK = t.near ? 0.55 : 0.15): void => {
    lightAt(light, p, n, keyOcc, lampK, lit);
    const k = inner + (1 - inner) * s;
    out.setRGB(LEAF.r * lit.r * k, LEAF.g * lit.g * k, LEAF.b * lit.b * k);
    // The atlas's grey is about 0.55: the veil target over it.
    const f = veilOf(p.x, p.y, p.z, 0.7);
    out.r += (light.haze.r * 1.8 - out.r) * f;
    out.g += (light.haze.g * 1.8 - out.g) * f;
    out.b += (light.haze.b * 1.8 - out.b) * f;
  };
  for (const t of trees) {
    const T = t.near ? near : far;
    const step = t.near ? 0.36 : 0.55;
    const span = t.h - t.crown0;
    let k = 0;
    for (let y = t.crown0; y < t.h - 0.25; y += step * (0.8 + 0.4 * h01(t.seed, k + 60)), k++) {
      const u = (y - t.crown0) / span;
      const nb = u > 0.86 ? 3 : t.near ? 5 : 4;
      const [cx, cz] = trunkCentre(t, y);
      for (let j = 0; j < nb; j++) {
        const a = k * 2.39996 + (j / nb) * Math.PI * 2 + (h01(t.seed * 7 + k, j + 70) - 0.5) * 0.7;
        const reach = branchReach(t, u, k * 5 + j);
        dir.set(Math.cos(a), 0, Math.sin(a));
        side.set(-dir.z, 0, dir.x);
        const r0 = trunkRadius(t, y, a) * 0.5;
        // The branch: up a little from the trunk, drooping to its tip (sugi sprays hang at their ends).
        const rise = 0.22 * reach;
        const droop = (0.5 + 0.25 * h01(t.seed + k, j + 80)) * reach;
        for (const [ri, s] of rows.entries()) {
          at[ri]!.set(cx + dir.x * (r0 + reach * s), t.y + y + rise * s - droop * s * s, cz + dir.z * (r0 + reach * s));
        }
        // The moon reaches the outside and the top of the crown; the inside is in its own shade.
        const keyOcc = (0.35 + 0.45 * Math.max(0, dir.dot(light.keyDir) + 0.2)) * (0.6 + 0.4 * u);
        nrm.copy(up).multiplyScalar(0.75).addScaledVector(dir, 0.55).normalize();
        for (const [ri, s] of rows.entries()) shade(t, at[ri]!, s, cols[ri]!, nrm, keyOcc, t.near ? 0.3 : 0.45);
        // Card 1: the spray lying flat (rolled a little), wide at its middle.
        const w = reach * (0.78 + 0.2 * h01(t.seed * 3 + k, j + 90));
        const roll = (h01(t.seed * 5 + k, j + 95) - 0.5) * 0.7;
        const cr = Math.cos(roll);
        const sr = Math.sin(roll);
        const card = (wv: number, sv: THREE.Vector3, yv: number, sink = 1): void => {
          for (const [ri] of rows.entries()) {
            const h = (wv / 2) * (ri === 0 ? 0.35 : 1);
            ea[ri]!.copy(at[ri]!).addScaledVector(sv, -h).add(new THREE.Vector3(0, -yv * h * sink, 0));
            eb[ri]!.copy(at[ri]!).addScaledVector(sv, h).add(new THREE.Vector3(0, yv * h * sink, 0));
          }
          for (let ri = 0; ri < rows.length - 1; ri++) {
            const s0 = rows[ri]!;
            const s1 = rows[ri + 1]!;
            T.quad(ea[ri]!, ea[ri + 1]!, eb[ri + 1]!, eb[ri]!, sprayU(s0, 0), sprayU(s1, 0), sprayU(s1, 1), sprayU(s0, 1), cols[ri]!, cols[ri + 1]!, cols[ri + 1]!, cols[ri]!);
          }
        };
        side.multiplyScalar(cr);
        card(w, side, sr);
        // Card 2 (near trees): the same spray crossing upright-ish, so a branch has body seen from the side and below.
        if (t.near) {
          side.set(-dir.z, 0, dir.x).multiplyScalar(0.35);
          card(w * 0.75, side, 0.94);
        }
      }
    }
    // The leader: an upright spray pair at the top.
    {
      const [cx, cz] = trunkCentre(t, t.h - 1.4);
      for (let j = 0; j < 2; j++) {
        const a = t.seed + j * Math.PI * 0.5;
        const sx = Math.cos(a) * 0.32;
        const sz = Math.sin(a) * 0.32;
        const b0 = new THREE.Vector3(cx, t.y + t.h - 1.6, cz);
        const b1 = new THREE.Vector3(cx, t.y + t.h + 0.35, cz);
        nrm.set(0, 1, 0);
        shade(t, b0, 0.4, cols[0]!, nrm, 0.8, 0.6);
        shade(t, b1, 1, cols[1]!, nrm, 0.9, 0.6);
        T.quad(new THREE.Vector3(b0.x - sx, b0.y, b0.z - sz), new THREE.Vector3(b1.x - sx * 0.3, b1.y, b1.z - sz * 0.3), new THREE.Vector3(b1.x + sx * 0.3, b1.y, b1.z + sz * 0.3), new THREE.Vector3(b0.x + sx, b0.y, b0.z + sz), sprayU(0, 0), sprayU(1, 0), sprayU(1, 1), sprayU(0, 1), cols[0]!, cols[1]!, cols[1]!, cols[0]!);
      }
    }
    // The core: a dark narrow cone inside the sprays (no sky through the middle of a crown). P7-321: from straight under
    // a crown its underside showed as a pale regular heptagon (lit from the lanterns below, lighter than the sprays round
    // it): now ten sides of uneven radius, shaded as the sprays are (normals up and out, no lantern light) and darker.
    {
      const seg = CORE.seg;
      const ring = (u: number, ri: number): Array<{ p: THREE.Vector3; c: THREE.Color }> => {
        const y = t.crown0 + 0.5 + u * (span - 1.2);
        const [cx, cz] = trunkCentre(t, y);
        // Narrowing to the trunk at its foot (an open flat bottom read as a hard dark disc from under the crowns).
        const r = branchReach(t, u, 999) * 0.26 * (u < 0.05 ? 0.2 : 1);
        const out: Array<{ p: THREE.Vector3; c: THREE.Color }> = [];
        for (let s = 0; s <= seg; s++) {
          const a = (s / seg) * Math.PI * 2 + t.seed;
          const rr = r * (1 - CORE.wobble / 2 + CORE.wobble * h01(t.seed * 11 + ri * 17 + (s % seg), 77));
          const p = new THREE.Vector3(cx + Math.cos(a) * rr, t.y + y - 0.3 * r, cz + Math.sin(a) * rr);
          const c = new THREE.Color();
          nrm.set(Math.cos(a) * 0.55, 0.75, Math.sin(a) * 0.55).normalize();
          shade(t, p, 0, c, nrm, 0.3, 0.42 * CORE.dark, 0);
          out.push({ p, c });
        }
        return out;
      };
      const us = [0, 0.12, 0.35, 0.65, 0.88, 1];
      let prev = ring(us[0]!, 0);
      const su = atlasUv(ATLAS.solid, 0.5, 0.5);
      for (let i = 1; i < us.length; i++) {
        const cur = ring(us[i]!, i);
        for (let s = 0; s < seg; s++) T.quad(prev[s]!.p, cur[s]!.p, cur[s + 1]!.p, prev[s + 1]!.p, su, su, su, su, prev[s]!.c, cur[s]!.c, cur[s + 1]!.c, prev[s + 1]!.c);
        prev = cur;
      }
    }
  }
  return { near: near.geometry(), far: far.geometry() };
}

// ---- The forest ring on the sky line -------------------------------------------------------------------------------------

/**
 * The forest on the sky line: a ring of cedar silhouettes 16 to 34 m out round the precinct (not over the side street and
 * the city to the west), each three crossed cards of the atlas's silhouette, coloured by distance (near dark, far toward
 * the haze: they stay silhouettes against the lit horizon).
 */
export function forestRingCards(haze: THREE.Color, dark: THREE.Color): THREE.BufferGeometry {
  const T = new Tris();
  const centre = { x: 15, z: 5 };
  const c = new THREE.Color();
  const cTop = new THREE.Color();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const cc = new THREE.Vector3();
  const d = new THREE.Vector3();
  for (let ring = 0; ring < 3; ring++) {
    const rad = 17 + ring * 7;
    const n = 26 + ring * 10;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + h01(i, ring + 20) * 0.15;
      const x = centre.x + Math.cos(ang) * (rad + (h01(i, ring) - 0.5) * 5) * 1.25;
      const z = centre.z + Math.sin(ang) * (rad + (h01(i, ring + 5) - 0.5) * 5);
      if (x < -1) continue;
      const hgt = 14 + h01(i, ring + 9) * 9 + ring * 2;
      const hw = 2.0 + h01(i, ring + 11) * 1.0;
      const y0 = -2 - ring * 1.5;
      const dist = Math.hypot(x - centre.x, (z - centre.z) * 1.25);
      // A grey of about 0.5 in the atlas: the colours are over it.
      const f = Math.min(0.75, Math.max(0.14, (dist - 14) / 32));
      c.copy(dark).lerp(haze, f).multiplyScalar(1.9);
      cTop.copy(dark).lerp(haze, Math.min(0.85, f + 0.12)).multiplyScalar(1.9);
      for (let q = 0; q < 3; q++) {
        const yaw = i * 0.7 + ring + (q * Math.PI) / 3;
        const sx = Math.cos(yaw) * hw;
        const sz = Math.sin(yaw) * hw;
        a.set(x - sx, y0, z - sz);
        b.set(x + sx, y0, z + sz);
        cc.set(x + sx, y0 + hgt, z + sz);
        d.set(x - sx, y0 + hgt, z - sz);
        T.quad(a, b, cc, d, atlasUv(ATLAS.tree, 0, 0), atlasUv(ATLAS.tree, 1, 0), atlasUv(ATLAS.tree, 1, 1), atlasUv(ATLAS.tree, 0, 1), c, c, cTop, cTop);
      }
    }
  }
  return T.geometry();
}
