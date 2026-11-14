/**
 * P7-253 surface quality sweep (debug only): the pure numbers behind `surfaceQuality.ts`.
 *
 * A surface sample is one screen ray's first hit. For the hit triangle we know its three world corners, its three UVs and
 * the texture's size, so the map from the surface (metres) to the texture (texels) is a 2 x 2 matrix J. Its singular
 * values s1 >= s2 are the texel densities along the surface's most and least detailed directions (texels per metre):
 * `stretch` = s1 / s2 (1 is square texels, 3 is a texel three times longer one way), `density` = sqrt(s1 s2).
 * Screen pixels per metre at the hit is `bufferHeight / (2 tan(fov / 2) depth)`. Texels per screen pixel along the least
 * detailed direction (`tpp` = s2 / ppm) under 1 means each texel is drawn bigger than a pixel: under 0.5 it reads soft or
 * blocky. Along the most detailed direction (`tppMax`) over 1.5 the texture is minified and needs mips.
 */

export type V3 = readonly [number, number, number];
export type V2 = readonly [number, number];

export interface TriTexel {
  /** Geometric mean texels per metre. */
  density: number;
  /** Texels per metre along the least and most detailed directions. */
  sMin: number;
  sMax: number;
  /** sMax / sMin (1 = square texels). */
  stretch: number;
}

const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3): number => Math.sqrt(dot(a, a));

/** Texel density and stretch of one triangle (world corners, UVs, texture size in texels). Null for a degenerate one. */
export function triangleTexel(p0: V3, p1: V3, p2: V3, uv0: V2, uv1: V2, uv2: V2, texW: number, texH: number): TriTexel | null {
  const e1 = sub(p1, p0);
  const e2 = sub(p2, p0);
  const l1 = len(e1);
  if (l1 < 1e-9) return null;
  // Orthonormal basis on the triangle's plane: a along e1, b perpendicular in the plane.
  const a: [number, number, number] = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
  const d = dot(e2, a);
  const r: [number, number, number] = [e2[0] - a[0] * d, e2[1] - a[1] * d, e2[2] - a[2] * d];
  const lr = len(r);
  if (lr < 1e-9) return null;
  // Edges in plane coordinates: e1 = (l1, 0), e2 = (d, lr).
  const x1 = l1;
  const x2 = d;
  const y2 = lr;
  // Edges in texel coordinates.
  const u1 = (uv1[0] - uv0[0]) * texW;
  const v1 = (uv1[1] - uv0[1]) * texH;
  const u2 = (uv2[0] - uv0[0]) * texW;
  const v2 = (uv2[1] - uv0[1]) * texH;
  // J maps plane coords to texel coords: [u; v] = J [x; y]. From e1: J[:,0] = (u1, v1) / x1. From e2: J[:,1].
  const j00 = u1 / x1;
  const j10 = v1 / x1;
  const j01 = (u2 - j00 * x2) / y2;
  const j11 = (v2 - j10 * x2) / y2;
  // Singular values of J.
  const p = j00 * j00 + j01 * j01 + j10 * j10 + j11 * j11;
  const det = Math.abs(j00 * j11 - j01 * j10);
  const disc = Math.sqrt(Math.max(0, p * p - 4 * det * det));
  const sMax = Math.sqrt(Math.max(0, (p + disc) / 2));
  const sMin = sMax > 0 ? det / sMax : 0;
  if (!(sMax > 0)) return null;
  return { density: Math.sqrt(sMax * Math.max(sMin, 1e-12)), sMin, sMax, stretch: sMin > 1e-9 ? sMax / sMin : Infinity };
}

/** Screen pixels per metre for a surface at view depth `depth` (metres), vertical fov in degrees, buffer height in px. */
export function pixelsPerMetre(depth: number, fovDeg: number, heightPx: number): number {
  return heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360) * Math.max(depth, 1e-4));
}

/** Largest angle (degrees) between a triangle's vertex normals: how coarse a smooth shaded curve is. */
export function facetAngle(n0: V3, n1: V3, n2: V3): number {
  const ang = (a: V3, b: V3): number => {
    const c = dot(a, b) / Math.max(1e-9, len(a) * len(b));
    return (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
  };
  return Math.max(ang(n0, n1), ang(n1, n2), ang(n0, n2));
}

/** The thresholds every report and the tests use. */
export const SURFACE_LIMITS = {
  /** Texels per screen pixel (least detailed direction) under this: blurry or blocky. */
  blurry: 0.5,
  /** Under this: soft (a texel a bit bigger than a pixel). */
  soft: 1,
  /** Texels per pixel (most detailed direction) over this without mips: shimmer. */
  minified: 1.5,
  /** Texel aspect over this: stretched. */
  stretch: 3,
  /** View angle off the normal over this (degrees) counts as grazing. */
  grazingDeg: 72,
  /** Anisotropy under this on a grazing textured sample counts as smeared. */
  grazingAniso: 8,
  /** Vertex normal spread over this (degrees) on a triangle drawn larger than facetPx: a visibly faceted curve. */
  facetDeg: 25,
  facetPx: 28,
} as const;

/** One screen ray's hit, after the scene side has measured it. */
export interface SurfaceSample {
  /** Group key: what to fix (texture id or material name, plus the mesh label). */
  key: string;
  label: string;
  material: string;
  texture: string | null;
  /** Texels per screen pixel along the least and most detailed directions (null without a map). */
  tpp: number | null;
  tppMax: number | null;
  stretch: number | null;
  /** Map sampling. */
  nearest: boolean;
  mips: boolean;
  anisotropy: number;
  /** Degrees between the view ray and the surface normal. */
  viewDeg: number;
  /** No map and no vertex colours. */
  flat: boolean;
  /** Has vertex colours (painted, not flat). */
  painted: boolean;
  decal: boolean;
  /** Near detail (detailTex.ts) adds finer texels here: `tpp` is the detail's. */
  detailed?: boolean;
  /** Facet angle of the triangle and its size on screen (px). */
  facetDeg: number;
  triPx: number;
  /** Floor, wall or ceiling by the world normal. */
  orient: 'floor' | 'wall' | 'ceiling';
}

export type SurfaceFlag = 'blurry' | 'soft' | 'pixelated' | 'shimmer' | 'stretched' | 'flat' | 'smeared' | 'faceted' | 'blurryDecal';

/** The quality problems one sample shows. */
export function flagsOf(s: SurfaceSample): SurfaceFlag[] {
  const L = SURFACE_LIMITS;
  const out: SurfaceFlag[] = [];
  if (s.tpp !== null) {
    if (s.tpp < L.blurry) out.push(s.decal ? 'blurryDecal' : 'blurry');
    else if (s.tpp < L.soft) out.push('soft');
    if (s.nearest && s.tpp < L.soft) out.push('pixelated');
    if (!s.mips && s.tppMax !== null && s.tppMax > L.minified) out.push('shimmer');
    if (s.stretch !== null && s.stretch > L.stretch) out.push('stretched');
    if (s.viewDeg > L.grazingDeg && s.anisotropy < L.grazingAniso) out.push('smeared');
  }
  if (s.flat) out.push('flat');
  if (s.facetDeg > L.facetDeg && s.triPx > L.facetPx) out.push('faceted');
  return out;
}

export interface SurfaceGroup {
  key: string;
  label: string;
  material: string;
  texture: string | null;
  /** Share of the samples that hit something (0..1). */
  share: number;
  /** Median and 10th percentile texels per pixel (null without a map). */
  tppMedian: number | null;
  tppP10: number | null;
  stretchMedian: number | null;
  /** Share of this group's samples per flag. */
  flags: Partial<Record<SurfaceFlag, number>>;
}

export interface SurfaceSummary {
  samples: number;
  hits: number;
  /** Share of hit samples per flag (0..1). */
  share: Record<SurfaceFlag, number>;
  /** Share of hit samples with a map. */
  textured: number;
  /** Share of hit samples with near detail (detailTex.ts). */
  detailed: number;
  tppMedian: number | null;
  groups: SurfaceGroup[];
}

const ALL_FLAGS: SurfaceFlag[] = ['blurry', 'soft', 'pixelated', 'shimmer', 'stretched', 'flat', 'smeared', 'faceted', 'blurryDecal'];

const quant = (xs: number[], q: number): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1) + 0.5)))]!;
};
const r3 = (n: number | null): number | null => (n === null || !Number.isFinite(n) ? n : Math.round(n * 1000) / 1000);

/** Shares per flag and the groups (most screen first, `top` of them) of one view's samples. */
export function summarise(samples: SurfaceSample[], total: number, top = 14): SurfaceSummary {
  const share = Object.fromEntries(ALL_FLAGS.map((f) => [f, 0])) as Record<SurfaceFlag, number>;
  const byKey = new Map<string, { s: SurfaceSample[]; flags: Map<SurfaceFlag, number> }>();
  const tpps: number[] = [];
  let textured = 0;
  let detailed = 0;
  for (const s of samples) {
    if (s.detailed) detailed++;
    const fl = flagsOf(s);
    for (const f of fl) share[f]++;
    if (s.tpp !== null) {
      textured++;
      tpps.push(s.tpp);
    }
    let g = byKey.get(s.key);
    if (!g) byKey.set(s.key, (g = { s: [], flags: new Map() }));
    g.s.push(s);
    for (const f of fl) g.flags.set(f, (g.flags.get(f) ?? 0) + 1);
  }
  const n = Math.max(1, samples.length);
  for (const f of ALL_FLAGS) share[f] = r3(share[f] / n)!;
  const groups: SurfaceGroup[] = [...byKey.entries()]
    .map(([key, g]) => {
      const first = g.s[0]!;
      const t = g.s.map((x) => x.tpp).filter((x): x is number => x !== null);
      const st = g.s.map((x) => x.stretch).filter((x): x is number => x !== null && Number.isFinite(x));
      return {
        key,
        label: first.label,
        material: first.material,
        texture: first.texture,
        share: r3(g.s.length / n)!,
        tppMedian: r3(quant(t, 0.5)),
        tppP10: r3(quant(t, 0.1)),
        stretchMedian: r3(quant(st, 0.5)),
        flags: Object.fromEntries([...g.flags.entries()].map(([f, c]) => [f, r3(c / g.s.length)!])),
      };
    })
    .sort((a, b) => b.share - a.share)
    .slice(0, top);
  return { samples: total, hits: samples.length, share, textured: r3(textured / n)!, detailed: r3(detailed / n)!, tppMedian: r3(quant(tpps, 0.5)), groups };
}

/**
 * How bad a finding is, for ranking across views: the screen share of the flag in that group times its weight
 * (blurry and pixelated count most; soft least). Used by the report tool.
 */
export const FLAG_WEIGHT: Record<SurfaceFlag, number> = {
  blurry: 3,
  pixelated: 3,
  blurryDecal: 2.5,
  stretched: 2,
  flat: 2,
  shimmer: 1.5,
  faceted: 1.5,
  smeared: 1,
  soft: 0.5,
};
