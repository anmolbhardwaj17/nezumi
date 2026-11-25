import * as THREE from 'three';
import type { PartBuilder, Xf } from './parts';
import { texAnisotropy } from '../../render/textureQuality';
import { markSharedTexture } from '../../render/sharedTextures';

/**
 * P7-241: the shared label atlas for packaging (cans, kitchen jars, the cigarette pack, the arcade's recycling box
 * stickers). One 256 x 320 canvas with mips (0.44 MB; P7-288 added the bottom 64 rows), drawn once and shared by every prop kit while any kit holds it.
 * Every printed face of these props is on the `label` prop surface, so the whole family is one material: at most one
 * more draw per region batch cell. Invented designs only: colour bands and shapes, no letters.
 *
 * Rects are canvas pixels, top left origin. `labelUV` turns one into texture UVs (v up). In Node (vitest) there is no
 * canvas: `labelAtlasPixels` fills each slot with its ground colour at 1/8 size, with the same UVs.
 */
export const LABEL_W = 256;
/** P7-288: 64 rows were added under the first 256 (the fire extinguisher's prints); every older slot kept its pixels. */
export const LABEL_H = 320;

export interface LabelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const r = (x: number, y: number, w: number, h: number): LabelRect => ({ x, y, w, h });

export const LABEL_ATLAS = {
  /** Eight can wraps (64 x 64; the wrap repeats twice round a can, so one repeat is about 10 x 10 cm). */
  cans: Array.from({ length: 8 }, (_, i) => r((i % 4) * 64, Math.floor(i / 4) * 64, 64, 64)),
  /** Kitchen jar labels (64 x 32, repeated twice round the jar). */
  jars: { chili: r(0, 128, 64, 32), sesame: r(64, 128, 64, 32), pepper: r(128, 128, 64, 32), menma: r(192, 128, 64, 32) },
  /** Round tops seen from above: a shaker's sifter, the menma jar's lid, a can's lid (score line and rivet). */
  sifter: r(0, 160, 32, 32),
  menmaLid: r(32, 160, 32, 32),
  canTop: r(64, 160, 32, 32),
  /** A pepper grinder's ribbed black top. */
  grinder: r(96, 160, 32, 32),
  /** The cigarette pack: front and back face, the narrow side, the top of the lid. */
  packFront: r(128, 160, 48, 64),
  packSide: r(176, 160, 16, 64),
  packTop: r(192, 160, 48, 16),
  /** Two stickers for the can recycling box: a can in a ring of arrows, a crossed out bottle. */
  stickers: [r(0, 192, 64, 64), r(64, 192, 64, 64)],
  /**
   * P7-244: Obaa Miso's stock in the den. A kraft carton's printed side (a red shipping band, black handling marks), the
   * square tin's paper label (a red plum roundel between green bands), the tea chest's paper label (a leaf and a red seal).
   */
  carton: r(192, 176, 64, 48),
  tin: r(128, 224, 64, 32),
  teaChest: r(192, 224, 64, 32),
  /**
   * P7-288: the fire extinguisher (`library/fireExtinguisher.ts`): the body's printed front panel (a red header, the three
   * fire class roundels, instruction blocks), the pressure gauge's dial, the red wall sign over it (a pictogram and an
   * arrow, no letters).
   */
  extLabel: r(0, 256, 48, 64),
  extGauge: r(48, 256, 32, 32),
  extSign: r(80, 256, 96, 40),
  /**
   * P7-302: the library cardboard box's side (soft mottled kraft, faint flutes, a damp tide mark low down; the printed
   * handling marks are geometry, sharp up close; the end walls use the left 56 px), and a disposable lighter's printed
   * sticker (a cream panel, a red band, a round mark, a row of dashes; no letters).
   */
  kraft: r(176, 256, 80, 48),
  kraftEnd: r(176, 256, 56, 48),
  lighter: r(176, 304, 48, 16),
} as const;

/** Every slot, for tests (no two overlap, all inside the canvas). */
export function labelRects(): LabelRect[] {
  const A = LABEL_ATLAS;
  return [...A.cans, ...Object.values(A.jars), A.sifter, A.menmaLid, A.canTop, A.grinder, A.packFront, A.packSide, A.packTop, ...A.stickers, A.carton, A.tin, A.teaChest, A.extLabel, A.extGauge, A.extSign, A.kraft, A.lighter];
}

/** UVs of a rect: [u0, v0, u1, v1] with v0 the rect's bottom. Half a pixel is trimmed so neighbours never bleed in. */
export function labelUV(rect: LabelRect): [number, number, number, number] {
  const e = 0.5;
  return [(rect.x + e) / LABEL_W, 1 - (rect.y + rect.h - e) / LABEL_H, (rect.x + rect.w - e) / LABEL_W, 1 - (rect.y + e) / LABEL_H];
}

/** Maps a geometry's 0..1 UVs (or the given vertex range's) onto a rect. */
export function fitUV(g: THREE.BufferGeometry, rect: LabelRect, from = 0, to = -1): void {
  const [u0, v0, u1, v1] = labelUV(rect);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const end = to < 0 ? uv.count : to;
  for (let i = from; i < end; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
}

/**
 * A printed wrap round a cylinder (a can body, a jar label): `repeats` copies of the rect round the circumference (each
 * copy is its own open arc, so the atlas never needs wrapping), `seg` segments in all, from y0 to y1 at radius `rad`.
 */
export function labelWrap(b: PartBuilder, rect: LabelRect, rad: number, y0: number, y1: number, xf?: Xf, seg = 16, repeats = 2, color = 0xffffff): void {
  const per = Math.max(2, Math.round(seg / repeats));
  for (let k = 0; k < repeats; k++) {
    const g = new THREE.CylinderGeometry(rad, rad, y1 - y0, per, 1, true, (k * Math.PI * 2) / repeats, (Math.PI * 2) / repeats);
    g.translate(0, (y0 + y1) / 2, 0);
    fitUV(g, rect);
    b.add('label', color, g, xf);
  }
}

/** A flat disc facing up (a lid's top), its UVs a circle inscribed in the rect. */
export function labelDisc(b: PartBuilder, rect: LabelRect, rad: number, y: number, xf?: Xf, seg = 14, color = 0xffffff): void {
  const g = new THREE.CircleGeometry(rad, seg);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  fitUV(g, rect);
  b.add('label', color, g, xf);
}

/** A flat quad facing +z (a sticker), centred at the transform's origin. */
export function labelQuad(b: PartBuilder, rect: LabelRect, w: number, h: number, xf?: Xf, color = 0xffffff): void {
  const g = new THREE.PlaneGeometry(w, h);
  fitUV(g, rect);
  b.add('label', color, g, xf);
}

/**
 * A printed box (a cigarette pack): BoxGeometry's faces are +x, -x, +y, -y, +z, -z, four vertices each; each face gets its
 * rect (the +z face is the front).
 */
export function labelBox(b: PartBuilder, size: [number, number, number], faces: { front: LabelRect; back: LabelRect; side: LabelRect; top: LabelRect; bottom: LabelRect }, xf?: Xf, color = 0xffffff): void {
  const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
  const order = [faces.side, faces.side, faces.top, faces.bottom, faces.front, faces.back];
  order.forEach((rect, i) => fitUV(g, rect, i * 4, i * 4 + 4));
  b.add('label', color, g, xf);
}

// ---- Can variety (P7-257) -------------------------------------------------------------------------------------------

/**
 * P7-257: a placed can shows one of the 8 can designs, picked from where it stands, with no new draw call. The can wraps
 * fill the atlas's top 128 rows (v above `CAN_V0`) as a 4 x 2 grid, so a design shift moves a wrap's UVs from its slot to the
 * slot `k` further on (mod 8); lids, jars and the rest live below and never move. A merged placement shifts its copy's
 * UVs (`shiftCanLabels`); an instanced one (a batch cell of 4 or more, the reactive clutter) carries the shift per
 * instance (`aCanVariant`) and draws with a label material patched by `useCanVariety`.
 */
export const CAN_VARIANTS = 8;
/** The can grid (4 x 2 slots of 64 px from the canvas's top left) in UV terms: v above `CAN_V0` is a can wrap. */
const CAN_DU = 64 / LABEL_W;
const CAN_DV = 64 / LABEL_H;
export const CAN_V0 = 1 - 2 * CAN_DV;
/** The can slot (0..7) a UV inside the can grid falls in. */
export function canSlotOf(u: number, v: number): number {
  const col = Math.min(3, Math.floor(u / CAN_DU));
  const row = Math.min(1, Math.floor((1 - v) / CAN_DV));
  return row * 4 + col;
}

/** The design shift for a can standing at (x, z): 0..7, steady for a placement, different for cans 5 cm apart. */
export function canVariantAt(x: number, z: number): number {
  const qx = Math.floor(x * 20);
  const qz = Math.floor(z * 20);
  const h = qx * 0.7548777 + qz * 0.5698403;
  return Math.floor((h - Math.floor(h)) * CAN_VARIANTS) % CAN_VARIANTS;
}

/** One UV (atlas space, v up) moved `k` can slots on; anything outside the can grid comes back as it was. */
export function shiftCanUV(u: number, v: number, k: number): [number, number] {
  if (v <= CAN_V0 || k % CAN_VARIANTS === 0) return [u, v];
  const col = Math.min(3, Math.floor(u / CAN_DU));
  const row = Math.min(1, Math.floor((1 - v) / CAN_DV));
  const j = (((row * 4 + col + k) % CAN_VARIANTS) + CAN_VARIANTS) % CAN_VARIANTS;
  return [u + ((j % 4) - col) * CAN_DU, v - (Math.floor(j / 4) - row) * CAN_DV];
}

/** Shifts every can wrap UV of a (label surface) geometry by `k` slots, in place. */
export function shiftCanLabels(g: THREE.BufferGeometry, k: number): void {
  if (k % CAN_VARIANTS === 0) return;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = shiftCanUV(uv.getX(i), uv.getY(i), k);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

/** A copy of an instanced label geometry carrying each instance's design shift (`aCanVariant`). */
export function canVariantGeometry(g: THREE.BufferGeometry, shifts: readonly number[]): THREE.BufferGeometry {
  const out = g.clone();
  out.setAttribute('aCanVariant', new THREE.InstancedBufferAttribute(new Float32Array(shifts), 1));
  return out;
}

const VARIETY_DECL = /* glsl */ `
attribute float aCanVariant;`;
// The same move as `shiftCanUV`, per vertex on the map UV.
const glf = (x: number): string => x.toFixed(6);
const VARIETY_BODY = /* glsl */ `
#ifdef USE_MAP
if ( vMapUv.y > ${glf(CAN_V0)} ) {
  float cCol = min( 3.0, floor( vMapUv.x / ${glf(CAN_DU)} ) );
  float cRow = min( 1.0, floor( ( 1.0 - vMapUv.y ) / ${glf(CAN_DV)} ) );
  float cJ = mod( cRow * 4.0 + cCol + aCanVariant, 8.0 );
  vMapUv += vec2( ( mod( cJ, 4.0 ) - cCol ) * ${glf(CAN_DU)}, - ( floor( cJ / 4.0 ) - cRow ) * ${glf(CAN_DV)} );
}
#endif`;

/** Patches a label material (its own copy: every mesh drawn with it needs `aCanVariant`) to shift can wraps per instance. Chains any earlier patch. */
export function useCanVariety(mat: THREE.Material): void {
  if (mat.userData['canVariety'] === true) return;
  mat.userData['canVariety'] = true;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${VARIETY_DECL}`).replace('#include <uv_vertex>', `#include <uv_vertex>${VARIETY_BODY}`);
  };
  mat.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|canVariety`;
  };
  mat.needsUpdate = true;
}

// ---- The texture ----------------------------------------------------------------------------------------------------

type RGB = readonly [number, number, number];
const css = (c: RGB, a = 1): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** Invented drink cans: ground, two accents and a mark. Light grounds, so a placement tint still reads as the can's colour. */
interface CanDesign {
  ground: RGB;
  band: RGB;
  accent: RGB;
  mark: 'swoosh' | 'waves' | 'leaf' | 'bean' | 'sun' | 'oval' | 'stripes' | 'zigzag';
}
export const CAN_DESIGNS: readonly CanDesign[] = [
  { ground: [236, 236, 232], band: [200, 40, 34], accent: [40, 40, 46], mark: 'swoosh' },
  { ground: [60, 120, 200], band: [240, 244, 248], accent: [20, 50, 110], mark: 'waves' },
  { ground: [200, 222, 160], band: [70, 130, 60], accent: [240, 240, 220], mark: 'leaf' },
  { ground: [232, 214, 180], band: [90, 56, 36], accent: [200, 150, 60], mark: 'bean' },
  { ground: [242, 150, 40], band: [250, 230, 120], accent: [200, 60, 30], mark: 'sun' },
  { ground: [222, 186, 92], band: [246, 242, 226], accent: [176, 36, 30], mark: 'oval' },
  { ground: [246, 226, 70], band: [250, 250, 240], accent: [70, 140, 50], mark: 'stripes' },
  { ground: [36, 36, 40], band: [120, 230, 90], accent: [220, 220, 228], mark: 'zigzag' },
];

/** The ground colour of each slot (the Node fallback paints these). */
function groundOf(): Array<[LabelRect, RGB]> {
  const A = LABEL_ATLAS;
  return [
    ...A.cans.map((c, i): [LabelRect, RGB] => [c, CAN_DESIGNS[i]?.ground ?? [220, 220, 220]]),
    [A.jars.chili, [236, 226, 204]],
    [A.jars.sesame, [176, 132, 80]],
    [A.jars.pepper, [34, 32, 30]],
    [A.jars.menma, [226, 212, 150]],
    [A.sifter, [230, 226, 214]],
    [A.menmaLid, [196, 170, 90]],
    [A.canTop, [200, 202, 206]],
    [A.grinder, [40, 38, 36]],
    [A.packFront, [232, 226, 212]],
    [A.packSide, [232, 226, 212]],
    [A.packTop, [232, 226, 212]],
    [A.stickers[0], [236, 238, 240]],
    [A.stickers[1], [236, 238, 240]],
    [A.carton, [196, 156, 104]],
    [A.tin, [232, 224, 200]],
    [A.teaChest, [226, 214, 180]],
    [A.extLabel, [236, 232, 222]],
    [A.extGauge, [240, 240, 236]],
    [A.extSign, [196, 36, 32]],
    [A.kraft, [196, 160, 118]],
    [A.lighter, [236, 230, 214]],
  ];
}

/** Node fallback: each slot's ground colour at 1/8 size, RGBA rows bottom to top like a DataTexture. */
export function labelAtlasPixels(): { data: Uint8Array; w: number; h: number } {
  const k = 8;
  const w = LABEL_W / k;
  const h = LABEL_H / k;
  const out = new Uint8Array(w * h * 4).fill(255);
  for (const [rect, c] of groundOf()) {
    for (let y = Math.floor(rect.y / k); y < Math.ceil((rect.y + rect.h) / k); y++) {
      for (let x = Math.floor(rect.x / k); x < Math.ceil((rect.x + rect.w) / k); x++) {
        const o = ((h - 1 - y) * w + x) * 4;
        out[o] = c[0];
        out[o + 1] = c[1];
        out[o + 2] = c[2];
        out[o + 3] = 255;
      }
    }
  }
  return { data: out, w, h };
}

let shared: { tex: THREE.Texture; users: number } | null = null;

/** The shared atlas texture (built on first use). Pair every call with `releaseLabelAtlas`. */
export function acquireLabelAtlas(): THREE.Texture {
  if (shared) {
    shared.users++;
    return shared.tex;
  }
  // P3-044: owned here, not by the regions whose materials draw it (`deepDispose` skips it).
  shared = { tex: markSharedTexture(makeLabelAtlas()), users: 1 };
  return shared.tex;
}

export function releaseLabelAtlas(): void {
  if (!shared) return;
  shared.users--;
  if (shared.users > 0) return;
  shared.tex.dispose();
  shared = null;
}

/** The atlas as a texture: a canvas in the browser, the Node fallback without a DOM. Mips on (cans are seen far off). */
export function makeLabelAtlas(): THREE.Texture {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g = canvas?.getContext('2d') ?? null;
  let tex: THREE.Texture;
  if (canvas && g) {
    canvas.width = LABEL_W;
    canvas.height = LABEL_H;
    drawLabelAtlas(g);
    tex = new THREE.CanvasTexture(canvas);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  } else {
    const px = labelAtlasPixels();
    tex = new THREE.DataTexture(px.data, px.w, px.h, THREE.RGBAFormat);
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = texAnisotropy();
  tex.needsUpdate = true;
  tex.name = 'label_atlas';
  return tex;
}

// ---- Drawing ----------------------------------------------------------------------------------------------------

function clip(g: CanvasRenderingContext2D, rect: LabelRect, fn: () => void): void {
  g.save();
  g.beginPath();
  g.rect(rect.x, rect.y, rect.w, rect.h);
  g.clip();
  fn();
  g.restore();
}

function drawCan(g: CanvasRenderingContext2D, rect: LabelRect, d: CanDesign): void {
  const { x, y, w, h } = rect;
  g.fillStyle = css(d.ground);
  g.fillRect(x, y, w, h);
  // Every can: a thin dark line near the top and the bottom (the printed edge), a small dark code block low down.
  const cx = x + w / 2;
  const cy = y + h * 0.48;
  g.fillStyle = css(d.band);
  g.strokeStyle = css(d.band);
  switch (d.mark) {
    case 'swoosh':
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(x - 4, y + h * 0.72);
      g.bezierCurveTo(x + w * 0.3, y + h * 0.2, x + w * 0.7, y + h * 0.9, x + w + 4, y + h * 0.3);
      g.stroke();
      g.fillStyle = css(d.accent);
      g.beginPath();
      g.arc(cx, y + h * 0.28, 6, 0, Math.PI * 2);
      g.fill();
      break;
    case 'waves':
      g.lineWidth = 4;
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        for (let i = 0; i <= 16; i++) {
          const px = x + (i / 16) * w;
          const py = y + h * (0.35 + k * 0.18) + Math.sin((i / 16) * Math.PI * 2) * 4;
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.stroke();
      }
      g.fillStyle = css(d.accent);
      g.fillRect(x, y + h * 0.08, w, 6);
      break;
    case 'leaf':
      g.fillRect(x, y + h * 0.76, w, h * 0.14);
      g.beginPath();
      g.ellipse(cx, cy, 9, 18, 0.5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = css(d.accent);
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(cx - 8, cy + 13);
      g.lineTo(cx + 8, cy - 13);
      g.stroke();
      break;
    case 'bean':
      g.fillRect(x, y, w, h * 0.42);
      g.fillStyle = css(d.accent);
      g.fillRect(x, y + h * 0.42, w, 3);
      g.fillStyle = css(d.band);
      g.beginPath();
      g.ellipse(cx, y + h * 0.66, 10, 13, 0.3, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = css(d.ground);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx - 3, y + h * 0.66 - 11);
      g.quadraticCurveTo(cx + 5, y + h * 0.66, cx - 1, y + h * 0.66 + 11);
      g.stroke();
      break;
    case 'sun':
      g.beginPath();
      g.arc(cx, cy, 12, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 3;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 15, cy + Math.sin(a) * 15);
        g.lineTo(cx + Math.cos(a) * 22, cy + Math.sin(a) * 22);
        g.stroke();
      }
      g.fillStyle = css(d.accent);
      g.fillRect(x, y + h - 9, w, 5);
      break;
    case 'oval':
      g.beginPath();
      g.ellipse(cx, cy, 20, 14, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = css(d.accent);
      g.fillRect(cx - 22, cy - 3, 44, 6);
      g.fillRect(x, y + 4, w, 4);
      g.fillRect(x, y + h - 8, w, 4);
      break;
    case 'stripes':
      g.lineWidth = 6;
      for (let i = -2; i < 6; i++) {
        g.beginPath();
        g.moveTo(x + i * 16, y + h);
        g.lineTo(x + i * 16 + h * 0.6, y);
        g.stroke();
      }
      g.fillStyle = css(d.accent);
      g.beginPath();
      g.ellipse(cx, cy, 11, 8, -0.4, 0, Math.PI * 2);
      g.fill();
      break;
    case 'zigzag':
      g.lineWidth = 4;
      g.beginPath();
      for (let i = 0; i <= 8; i++) {
        const px = x + (i / 8) * w;
        const py = cy + (i % 2 ? -10 : 10);
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.stroke();
      g.fillStyle = css(d.accent);
      g.fillRect(x, y + h * 0.16, w, 3);
      g.fillRect(x, y + h * 0.82, w, 3);
      break;
  }
  // The printed rims (where the label ends at the neck and the foot) and a tiny dark code box.
  g.fillStyle = 'rgba(20,20,24,0.55)';
  g.fillRect(x, y, w, 1.5);
  g.fillRect(x, y + h - 1.5, w, 1.5);
  g.fillRect(x + w * 0.72, y + h * 0.86, 7, 4);
  // Cylinder shading is done by the light; a soft vertical gloss keeps the print from reading flat at rat eye.
  const gl = g.createLinearGradient(x, 0, x + w, 0);
  gl.addColorStop(0, 'rgba(255,255,255,0)');
  gl.addColorStop(0.3, 'rgba(255,255,255,0.12)');
  gl.addColorStop(0.42, 'rgba(255,255,255,0)');
  gl.addColorStop(1, 'rgba(0,0,0,0.06)');
  g.fillStyle = gl;
  g.fillRect(x, y, w, h);
}

function drawJars(g: CanvasRenderingContext2D): void {
  const J = LABEL_ATLAS.jars;
  // Chili (shichimi): cream paper, red bands, a red pepper with a green stem.
  clip(g, J.chili, () => {
    const { x, y, w, h } = J.chili;
    g.fillStyle = 'rgb(236,226,204)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(186,36,28)';
    g.fillRect(x, y, w, 5);
    g.fillRect(x, y + h - 5, w, 5);
    g.beginPath();
    g.ellipse(x + w / 2, y + h / 2, 17, 5.5, -0.25, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgb(70,130,50)';
    g.fillRect(x + w / 2 + 14, y + h / 2 - 8, 6, 4);
    g.fillStyle = 'rgb(224,150,40)';
    for (let i = 0; i < 5; i++) g.fillRect(x + 6 + i * 3, y + 9 + (i % 2) * 9, 2, 2);
  });
  // Sesame: kraft brown, a dark band, cream seeds scattered.
  clip(g, J.sesame, () => {
    const { x, y, w, h } = J.sesame;
    g.fillStyle = 'rgb(176,132,80)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(60,40,24)';
    g.fillRect(x, y + h - 9, w, 6);
    g.fillStyle = 'rgb(246,234,200)';
    for (let i = 0; i < 22; i++) {
      const sx = x + 4 + ((i * 37) % 56);
      const sy = y + 4 + ((i * 23) % 16);
      g.beginPath();
      g.ellipse(sx, sy, 2.4, 1.3, (i * 0.7) % 3, 0, Math.PI * 2);
      g.fill();
    }
  });
  // Pepper: black, a white roundel with dark peppercorns.
  clip(g, J.pepper, () => {
    const { x, y, w, h } = J.pepper;
    g.fillStyle = 'rgb(34,32,30)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(236,232,222)';
    g.beginPath();
    g.arc(x + w / 2, y + h / 2, 11, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgb(46,40,34)';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      g.beginPath();
      g.arc(x + w / 2 + Math.cos(a) * 5, y + h / 2 + Math.sin(a) * 5, 2.2, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgb(200,160,60)';
    g.fillRect(x, y + 3, w, 2);
    g.fillRect(x, y + h - 5, w, 2);
  });
  // Menma: pale yellow, green bands, bamboo shoot cones.
  clip(g, J.menma, () => {
    const { x, y, w, h } = J.menma;
    g.fillStyle = 'rgb(226,212,150)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(60,110,60)';
    g.fillRect(x, y, w, 6);
    g.fillRect(x, y + h - 4, w, 4);
    for (const [cx, k] of [[x + 20, 1], [x + 32, 0.8], [x + 44, 1]] as const) {
      g.fillStyle = 'rgb(176,120,52)';
      g.beginPath();
      g.moveTo(cx, y + 8);
      g.lineTo(cx + 6 * k, y + h - 6);
      g.lineTo(cx - 6 * k, y + h - 6);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgb(130,84,36)';
      g.lineWidth = 1;
      for (let j = 0; j < 3; j++) {
        g.beginPath();
        g.moveTo(cx - 4 * k, y + 14 + j * 4);
        g.lineTo(cx + 4 * k, y + 12 + j * 4);
        g.stroke();
      }
    }
  });
}

function drawTops(g: CanvasRenderingContext2D): void {
  const A = LABEL_ATLAS;
  // Sifter: cream plastic with a ring of holes.
  clip(g, A.sifter, () => {
    const { x, y, w, h } = A.sifter;
    g.fillStyle = 'rgb(230,226,214)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(40,34,28)';
    for (const [rr, n] of [[0, 1], [5.5, 6], [10.5, 12]] as const) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        g.beginPath();
        g.arc(x + w / 2 + Math.cos(a) * rr, y + h / 2 + Math.sin(a) * rr, 1.3, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
  // Menma lid: gold metal with a pressed ring and a dimple.
  clip(g, A.menmaLid, () => {
    const { x, y, w, h } = A.menmaLid;
    g.fillStyle = 'rgb(196,170,90)';
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgb(150,124,60)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x + w / 2, y + h / 2, 11, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = 'rgb(226,206,140)';
    g.beginPath();
    g.arc(x + w / 2 - 2, y + h / 2 - 2, 5, 0, Math.PI * 2);
    g.fill();
  });
  // Can lid: aluminium, the score line of the opening and the rivet.
  clip(g, A.canTop, () => {
    const { x, y, w, h } = A.canTop;
    g.fillStyle = 'rgb(200,202,206)';
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgb(120,122,128)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(x + w / 2, y + h / 2, 13, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.ellipse(x + w / 2, y + h / 2 - 7, 5, 4, 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = 'rgb(150,152,158)';
    g.beginPath();
    g.arc(x + w / 2, y + h / 2 + 1, 1.6, 0, Math.PI * 2);
    g.fill();
  });
  // Grinder: black with radial ribs.
  clip(g, A.grinder, () => {
    const { x, y, w, h } = A.grinder;
    g.fillStyle = 'rgb(40,38,36)';
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgb(84,80,76)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath();
      g.moveTo(x + w / 2 + Math.cos(a) * 6, y + h / 2 + Math.sin(a) * 6);
      g.lineTo(x + w / 2 + Math.cos(a) * 15, y + h / 2 + Math.sin(a) * 15);
      g.stroke();
    }
  });
}

function drawPack(g: CanvasRenderingContext2D): void {
  const A = LABEL_ATLAS;
  const cream = 'rgb(232,226,212)';
  const red = 'rgb(158,42,36)';
  const gold = 'rgb(201,162,74)';
  // Front: the lid's front (top 20 px) cream with a red chevron, the body cream over a red foot band, a gold line, a crest.
  clip(g, A.packFront, () => {
    const { x, y, w, h } = A.packFront;
    g.fillStyle = cream;
    g.fillRect(x, y, w, h);
    g.fillStyle = red;
    g.beginPath();
    g.moveTo(x, y + 4);
    g.lineTo(x + w / 2, y + 14);
    g.lineTo(x + w, y + 4);
    g.lineTo(x + w, y + 9);
    g.lineTo(x + w / 2, y + 19);
    g.lineTo(x, y + 9);
    g.closePath();
    g.fill();
    g.fillRect(x, y + h - 20, w, 20);
    g.fillStyle = gold;
    g.fillRect(x, y + h - 22, w, 2.5);
    // A crest: a gold ring with two wings and a red dot.
    const cx = x + w / 2;
    const cy = y + 32;
    g.strokeStyle = gold;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, 7, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = gold;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(cx + s * 8, cy - 2);
      g.lineTo(cx + s * 18, cy - 6);
      g.lineTo(cx + s * 16, cy + 1);
      g.lineTo(cx + s * 8, cy + 3);
      g.closePath();
      g.fill();
    }
    g.fillStyle = red;
    g.beginPath();
    g.arc(cx, cy, 3, 0, Math.PI * 2);
    g.fill();
    // The small warning panel at the foot (blank pale box, no text).
    g.fillStyle = 'rgb(236,232,222)';
    g.fillRect(x + 6, y + h - 14, w - 12, 8);
  });
  clip(g, A.packSide, () => {
    const { x, y, w, h } = A.packSide;
    g.fillStyle = cream;
    g.fillRect(x, y, w, h);
    g.fillStyle = red;
    g.fillRect(x, y + h - 20, w, 20);
    g.fillRect(x, y + 4, w, 5);
    g.fillStyle = gold;
    g.fillRect(x, y + h - 22, w, 2.5);
  });
  clip(g, A.packTop, () => {
    const { x, y, w, h } = A.packTop;
    g.fillStyle = cream;
    g.fillRect(x, y, w, h);
    g.fillStyle = red;
    g.fillRect(x, y + h / 2 - 2, w, 4);
  });
}

function drawStickers(g: CanvasRenderingContext2D): void {
  const [a, b] = LABEL_ATLAS.stickers;
  // A can in a ring of three arrows (the recycling mark), blue on white with a blue border.
  clip(g, a, () => {
    const { x, y, w, h } = a;
    const cx = x + w / 2;
    const cy = y + h / 2;
    g.fillStyle = 'rgb(236,238,240)';
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgb(30,90,170)';
    g.lineWidth = 4;
    g.strokeRect(x + 3, y + 3, w - 6, h - 6);
    g.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      const a0 = (i * Math.PI * 2) / 3 + 0.25;
      const a1 = a0 + 1.55;
      g.beginPath();
      g.arc(cx, cy, 19, a0, a1);
      g.stroke();
      const hx = cx + Math.cos(a1) * 19;
      const hy = cy + Math.sin(a1) * 19;
      const tx = -Math.sin(a1);
      const ty = Math.cos(a1);
      g.fillStyle = 'rgb(30,90,170)';
      g.beginPath();
      g.moveTo(hx + tx * 6, hy + ty * 6);
      g.lineTo(hx + Math.cos(a1) * 5, hy + Math.sin(a1) * 5);
      g.lineTo(hx - Math.cos(a1) * 5, hy - Math.sin(a1) * 5);
      g.closePath();
      g.fill();
    }
    // The can, tilted: a body with a pale top ellipse and a darker foot, nothing that reads as a letter.
    g.save();
    g.translate(cx, cy);
    g.rotate(0.35);
    g.fillStyle = 'rgb(30,90,170)';
    g.fillRect(-7, -9, 14, 19);
    g.beginPath();
    g.ellipse(0, 10, 7, 2.5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgb(150,180,220)';
    g.beginPath();
    g.ellipse(0, -9, 7, 2.5, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  });
  // A bottle crossed out (no bottles here): red ring and bar over a dark bottle.
  clip(g, b, () => {
    const { x, y, w, h } = b;
    const cx = x + w / 2;
    const cy = y + h / 2;
    g.fillStyle = 'rgb(236,238,240)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(46,44,42)';
    g.fillRect(cx - 6, cy - 4, 12, 18);
    g.beginPath();
    g.moveTo(cx - 6, cy - 4);
    g.lineTo(cx - 2.5, cy - 11);
    g.lineTo(cx + 2.5, cy - 11);
    g.lineTo(cx + 6, cy - 4);
    g.closePath();
    g.fill();
    g.fillRect(cx - 2.5, cy - 17, 5, 7);
    g.strokeStyle = 'rgb(200,40,36)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(cx, cy, 22, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(cx - 15, cy - 15);
    g.lineTo(cx + 15, cy + 15);
    g.stroke();
  });
}

/** Draws every slot (about 1 ms). */
export function drawLabelAtlas(g: CanvasRenderingContext2D): void {
  g.fillStyle = 'rgb(200,200,200)';
  g.fillRect(0, 0, LABEL_W, LABEL_H);
  LABEL_ATLAS.cans.forEach((rect, i) => clip(g, rect, () => drawCan(g, rect, CAN_DESIGNS[i] as CanDesign)));
  drawJars(g);
  drawTops(g);
  drawPack(g);
  drawStickers(g);
  drawDenStock(g);
  drawExtinguisher(g);
  drawKraftAndLighter(g);
}

/** P7-302: the cardboard box's kraft side and the lighter's sticker. Invented marks only, no letters. */
function drawKraftAndLighter(g: CanvasRenderingContext2D): void {
  const { kraft, lighter } = LABEL_ATLAS;
  clip(g, kraft, () => {
    const { x, y, w, h } = kraft;
    g.fillStyle = 'rgb(196,160,118)';
    g.fillRect(x, y, w, h);
    // Soft mottling: big pale and dark blots, so the side still reads as board when the 80 px are spread over 45 cm.
    for (let i = 0; i < 26; i++) {
      const px = x + ((i * 37) % w);
      const py = y + ((i * 23) % h);
      const rad = 4 + ((i * 7) % 6);
      const grd = g.createRadialGradient(px, py, 0, px, py, rad);
      const c = i % 3 === 0 ? '150,112,70' : '226,192,144';
      grd.addColorStop(0, `rgba(${c},0.22)`);
      grd.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = grd;
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
    // Faint vertical flutes (the corrugation showing through the liner).
    for (let i = 0; i < w; i += 4) {
      g.fillStyle = 'rgba(160,122,80,0.10)';
      g.fillRect(x + i, y, 1.2, h);
    }
    // A damp tide mark along the bottom.
    const tide = g.createLinearGradient(0, y + h - 9, 0, y + h);
    tide.addColorStop(0, 'rgba(120,84,48,0)');
    tide.addColorStop(0.35, 'rgba(120,84,48,0.35)');
    tide.addColorStop(1, 'rgba(96,66,38,0.45)');
    g.fillStyle = tide;
    g.fillRect(x, y + h - 9, w, 9);
  });
  clip(g, lighter, () => {
    const { x, y, w, h } = lighter;
    g.fillStyle = 'rgb(236,230,214)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(186,40,36)';
    g.fillRect(x, y, 10, h);
    g.fillStyle = 'rgb(236,230,214)';
    g.beginPath();
    g.arc(x + 5, y + h / 2, 3.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgb(186,40,36)';
    g.beginPath();
    g.arc(x + 5, y + h / 2, 1.6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgb(40,36,34)';
    g.fillRect(x + 14, y + 4, 22, 3);
    for (let i = 0; i < 6; i++) g.fillRect(x + 14 + i * 5, y + 10, 3, 1.6);
    g.fillStyle = 'rgb(46,96,150)';
    g.fillRect(x + w - 6, y, 6, h);
  });
}

/** P7-244: the den stock's prints. Invented marks only, no letters. */
function drawDenStock(g: CanvasRenderingContext2D): void {
  const { carton, tin, teaChest } = LABEL_ATLAS;
  // Kraft carton side: mottled brown, a red band along the top, a printed black box outline holding two handling marks
  // (a stemmed glass and an umbrella), a darker taped seam down the middle.
  clip(g, carton, () => {
    const { x, y, w, h } = carton;
    g.fillStyle = 'rgb(196,156,104)';
    g.fillRect(x, y, w, h);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = i % 2 ? 'rgba(150,110,66,0.35)' : 'rgba(220,186,136,0.35)';
      g.fillRect(x + ((i * 29) % w), y + ((i * 17) % h), 3 + (i % 4), 1 + (i % 2));
    }
    g.fillStyle = 'rgb(176,40,32)';
    g.fillRect(x, y + 3, w, 6);
    g.strokeStyle = 'rgb(40,32,26)';
    g.lineWidth = 2;
    g.strokeRect(x + 8, y + 15, 30, 24);
    g.fillStyle = 'rgb(40,32,26)';
    // The glass: a bowl, a stem and a foot.
    g.beginPath();
    g.moveTo(x + 13, y + 19);
    g.lineTo(x + 21, y + 19);
    g.lineTo(x + 19, y + 26);
    g.lineTo(x + 15, y + 26);
    g.closePath();
    g.fill();
    g.fillRect(x + 16.2, y + 26, 1.6, 6);
    g.fillRect(x + 13.5, y + 32, 7, 1.8);
    // The umbrella: a half disc, a shaft and a hook.
    g.beginPath();
    g.arc(x + 30, y + 25, 6, Math.PI, 0);
    g.closePath();
    g.fill();
    g.fillRect(x + 29.3, y + 25, 1.4, 8);
    g.fillRect(x + 27.5, y + 32, 3, 1.4);
    // A row of dark dashes (a printed lot code) and a ring stamp on the right.
    for (let i = 0; i < 4; i++) g.fillRect(x + 44 + i * 4, y + 36, 2.5, 2);
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x + 51, y + 24, 6.5, 0, Math.PI * 2);
    g.stroke();
  });
  // Square tin label: cream paper, green bands, a red plum roundel with a pale five petal blossom.
  clip(g, tin, () => {
    const { x, y, w, h } = tin;
    g.fillStyle = 'rgb(232,224,200)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(46,96,60)';
    g.fillRect(x, y, w, 5);
    g.fillRect(x, y + h - 5, w, 5);
    g.fillStyle = 'rgb(186,38,44)';
    g.beginPath();
    g.arc(x + w / 2, y + h / 2, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgb(246,226,226)';
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      g.beginPath();
      g.arc(x + w / 2 + Math.cos(a) * 3.6, y + h / 2 + Math.sin(a) * 3.6, 2.4, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgb(46,96,60)';
    g.fillRect(x + 6, y + 13, 14, 2);
    g.fillRect(x + w - 20, y + 13, 14, 2);
    g.fillRect(x + 6, y + 18, 10, 1.5);
    g.fillRect(x + w - 16, y + 18, 10, 1.5);
  });
  // Tea chest label: old paper with a dark border, a green tea leaf and a red square seal.
  clip(g, teaChest, () => {
    const { x, y, w, h } = teaChest;
    g.fillStyle = 'rgb(226,214,180)';
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgb(60,44,30)';
    g.lineWidth = 1.5;
    g.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
    g.fillStyle = 'rgb(70,120,56)';
    g.beginPath();
    g.ellipse(x + 18, y + h / 2, 10, 5, -0.5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgb(200,224,170)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + 10, y + h / 2 + 4);
    g.lineTo(x + 26, y + h / 2 - 4);
    g.stroke();
    g.fillStyle = 'rgb(180,40,34)';
    g.fillRect(x + 42, y + 8, 14, 14);
    g.fillStyle = 'rgb(226,214,180)';
    g.fillRect(x + 45, y + 11, 8, 2);
    g.fillRect(x + 45, y + 17, 8, 2);
    g.fillStyle = 'rgb(60,44,30)';
    g.fillRect(x + 32, y + 9, 6, 1.5);
    g.fillRect(x + 32, y + 14, 6, 1.5);
    g.fillRect(x + 32, y + 19, 6, 1.5);
  });
}

/**
 * P7-288: the fire extinguisher's prints. The body's front panel is the familiar Japanese one: cream paper under a red header,
 * the three fire class roundels (white, yellow, blue), blocks of fine dark print and three small "how to use" boxes. The gauge
 * dial: a white face, a green band between red ends, a needle in the green. The wall sign: a red plate with a thin white
 * border, a white extinguisher and flame pictogram (like ISO 7010 F001) and a white arrow pointing down. No letters.
 */
function drawExtinguisher(g: CanvasRenderingContext2D): void {
  const { extLabel, extGauge, extSign } = LABEL_ATLAS;
  const RED = 'rgb(196,36,32)';
  const INK = 'rgb(38,34,32)';
  clip(g, extLabel, () => {
    const { x, y, w, h } = extLabel;
    g.fillStyle = 'rgb(236,232,222)';
    g.fillRect(x, y, w, h);
    g.fillStyle = RED;
    g.fillRect(x, y, w, 11);
    g.fillRect(x, y + h - 3, w, 3);
    g.fillStyle = 'rgba(250,246,236,0.9)';
    g.fillRect(x + 8, y + 4, 32, 2.4);
    // The three fire class roundels, each ringed in dark print.
    const roundel = (cx: number, c: string): void => {
      g.fillStyle = INK;
      g.beginPath();
      g.arc(cx, y + 19, 5.6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = c;
      g.beginPath();
      g.arc(cx, y + 19, 4.4, 0, Math.PI * 2);
      g.fill();
    };
    roundel(x + 11, 'rgb(250,250,246)');
    roundel(x + 24, 'rgb(244,200,36)');
    roundel(x + 37, 'rgb(40,92,186)');
    // Fine print: rows of short dark dashes (the instructions).
    g.fillStyle = 'rgba(38,34,32,0.85)';
    for (let row = 0; row < 5; row++) {
      let px = x + 4;
      const py = y + 28 + row * 3.4;
      for (let k = 0; px < x + w - 5; k++) {
        const len = 2 + ((row * 7 + k * 5) % 5);
        g.fillRect(px, py, len, 1.6);
        px += len + 1.2;
      }
    }
    // Three "how to use" boxes: a pin pulled, the hose aimed, the lever squeezed (simple strokes).
    g.strokeStyle = INK;
    g.lineWidth = 1;
    for (let k = 0; k < 3; k++) {
      const bx = x + 4 + k * 14;
      g.strokeRect(bx + 0.5, y + 46.5, 12, 11);
      g.fillStyle = RED;
      g.fillRect(bx + 4, y + 50, 4, 6);
      g.fillStyle = INK;
      if (k === 0) g.fillRect(bx + 7, y + 48, 4, 1.5);
      if (k === 1) g.fillRect(bx + 8, y + 51, 3, 1.5);
      if (k === 2) g.fillRect(bx + 3, y + 48.5, 6, 1.5);
    }
  });
  clip(g, extGauge, () => {
    const { x, y, w, h } = extGauge;
    const cx = x + w / 2;
    const cy = y + h / 2;
    g.fillStyle = 'rgb(60,62,66)';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgb(244,244,240)';
    g.beginPath();
    g.arc(cx, cy, 14, 0, Math.PI * 2);
    g.fill();
    const arc = (a0: number, a1: number, c: string): void => {
      g.strokeStyle = c;
      g.lineWidth = 3.4;
      g.beginPath();
      g.arc(cx, cy + 2, 9, a0, a1);
      g.stroke();
    };
    arc(Math.PI * 1.08, Math.PI * 1.32, 'rgb(200,40,34)');
    arc(Math.PI * 1.32, Math.PI * 1.68, 'rgb(40,160,70)');
    arc(Math.PI * 1.68, Math.PI * 1.92, 'rgb(200,40,34)');
    g.strokeStyle = INK;
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(cx, cy + 2);
    g.lineTo(cx + 3.4, cy - 7);
    g.stroke();
    g.fillStyle = INK;
    g.beginPath();
    g.arc(cx, cy + 2, 1.8, 0, Math.PI * 2);
    g.fill();
  });
  clip(g, extSign, () => {
    const { x, y, w, h } = extSign;
    g.fillStyle = RED;
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgb(248,244,236)';
    g.lineWidth = 1.6;
    g.strokeRect(x + 3, y + 3, w - 6, h - 6);
    g.fillStyle = 'rgb(248,244,236)';
    // The extinguisher: a rounded body, the head and lever, the hose curling to a nozzle.
    const bx = x + 14;
    const by = y + 14;
    g.beginPath();
    g.moveTo(bx, by + 4);
    g.quadraticCurveTo(bx, by, bx + 4, by);
    g.lineTo(bx + 6, by);
    g.quadraticCurveTo(bx + 10, by, bx + 10, by + 4);
    g.lineTo(bx + 10, by + 19);
    g.lineTo(bx, by + 19);
    g.closePath();
    g.fill();
    g.fillRect(bx + 3, by - 4, 4, 4);
    g.fillRect(bx + 1, by - 6, 10, 2);
    g.strokeStyle = 'rgb(248,244,236)';
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(bx + 7, by - 3);
    g.bezierCurveTo(bx + 16, by - 3, bx + 15, by + 10, bx + 12, by + 13);
    g.stroke();
    // The flame beside it.
    const fx = x + 36;
    const fy = y + 33;
    g.beginPath();
    g.moveTo(fx, fy);
    g.bezierCurveTo(fx - 8, fy - 3, fx - 5, fy - 12, fx - 1, fy - 16);
    g.bezierCurveTo(fx - 1, fy - 10, fx + 2, fy - 11, fx + 3, fy - 20);
    g.bezierCurveTo(fx + 9, fy - 13, fx + 9, fy - 4, fx, fy);
    g.closePath();
    g.fill();
    g.fillStyle = RED;
    g.beginPath();
    g.ellipse(fx + 1, fy - 5, 2.2, 4, 0, 0, Math.PI * 2);
    g.fill();
    // A rule between the pictogram and the arrow, then the arrow pointing down at the extinguisher.
    g.fillStyle = 'rgb(248,244,236)';
    g.fillRect(x + 52, y + 9, 1.4, h - 18);
    const ax = x + 72;
    g.fillRect(ax - 4, y + 8, 8, 13);
    g.beginPath();
    g.moveTo(ax - 11, y + 20);
    g.lineTo(ax + 11, y + 20);
    g.lineTo(ax, y + 33);
    g.closePath();
    g.fill();
  });
}
